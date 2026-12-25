import SwiftUI
import UIKit

struct SessionSharePayload: Identifiable {
    let id = UUID()
    let image: UIImage?
    let text: String
    let url: URL

    @MainActor static func make(session: PokerSession, hands: [SavedHand], topLeakPatched: String?) -> SessionSharePayload {
        let recap = SessionRecapSummary(session: session, hands: hands, topLeakPatched: topLeakPatched)
        let renderer = ImageRenderer(content: SessionShareCard(recap: recap)
            .environment(\.colorScheme, .light).environment(\.dynamicTypeSize, .large))
        renderer.scale = 3

        var lines = [
            "River session recap · \(session.stakes) · \(session.currency)",
            "\(session.money(session.net, signed: true)) net P&L"
        ]
        if let duration = session.durationLabel { lines.append(duration) }
        if let rate = session.bbPerHour { lines.append(formattedBBPerHour(rate)) }
        if session.homeGame != nil { lines.append("\(session.money(session.totalBuyIn)) invested · \(session.money(session.rebuysTotal)) in rebuys") }
        lines.append("River accuracy: \(recap.accuracyLabel)")
        if let hand = recap.biggestPotHand {
            let cards = hand.table.hero.compactMap { $0 }.map { $0.rank + $0.symbol }.joined(separator: " ")
            let pot = hand.table.money(hand.table.pot)
            lines.append("Biggest pot: \(pot)\(cards.isEmpty ? "" : " (\(cards))")")
        } else {
            lines.append("Biggest pot: Not logged")
        }
        lines.append("Top leak patched: \(recap.topLeakPatched ?? "None yet")")
        return .init(image: renderer.uiImage, text: lines.joined(separator: " · ") + "\n" + recap.shareURL.absoluteString,
                     url: recap.shareURL)
    }
}

private extension SessionRecapSummary {
    var accuracyLabel: String { adviceMatchPercent.map { "\($0)%" } ?? "Not reviewed" }
}

struct SessionActivitySheet: UIViewControllerRepresentable {
    let payload: SessionSharePayload

    func makeUIViewController(context: Context) -> UIActivityViewController {
        var items: [Any] = [payload.text]
        if let image = payload.image { items.append(image) }
        items.append(payload.url)
        return UIActivityViewController(activityItems: items, applicationActivities: nil)
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

private struct SessionShareCard: View {
    let recap: SessionRecapSummary
    private var session: PokerSession { recap.session }

    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                Image(systemName: "suit.spade.fill").font(.system(size: 22))
                Text("river").font(.system(size: 32, weight: .semibold, design: .serif)).tracking(-1)
                Spacer()
                Text("SESSION RECAP").font(.system(size: 9, weight: .bold)).tracking(1.6)
            }.foregroundStyle(Palette.green)

            VStack(alignment: .leading, spacing: 7) {
                Eyebrow(text: "\(session.stakes) · \(session.currency)")
                Text(session.title).font(.system(size: 36, design: .serif)).lineLimit(2)
                Text(session.date, format: .dateTime.month(.wide).day().year())
                    .font(.subheadline).foregroundStyle(Palette.muted)
            }.foregroundStyle(Palette.ink)

            VStack(alignment: .leading, spacing: 14) {
                Eyebrow(text: "Net P&L")
                Text(session.money(session.net, signed: true))
                    .font(.system(size: 46, weight: .medium, design: .rounded)).monospacedDigit()
                    .foregroundStyle(session.net < 0 ? Palette.red : Palette.green)
                    .lineLimit(1).minimumScaleFactor(0.5)
                Divider()
                Grid(alignment: .topLeading, horizontalSpacing: 20, verticalSpacing: 12) {
                    GridRow {
                        stat(session.homeGame == nil ? "Buy-in" : "Total invested", session.money(session.totalBuyIn))
                        stat("Cash-out", session.money(session.cashOut))
                    }
                    GridRow {
                        stat("Duration", session.durationLabel ?? "Not logged")
                        stat("River accuracy", recap.accuracyLabel)
                    }
                    if session.homeGame != nil {
                        GridRow {
                            stat("Rebuys", session.money(session.rebuysTotal))
                            stat("Win rate", session.bbPerHour.map { formattedBBPerHour($0) } ?? "—")
                        }
                    }
                }
            }.padding(18).frame(maxWidth: .infinity, alignment: .leading)
                .background(.white, in: RoundedRectangle(cornerRadius: 20))

            if let hand = recap.biggestPotHand {
                VStack(alignment: .leading, spacing: 13) {
                    HStack(spacing: 6) {
                        ForEach(Array(hand.table.hero.enumerated()), id: \.offset) { _, card in
                            PlayingCardView(card: card, width: 34)
                        }
                        Spacer()
                        VStack(alignment: .trailing, spacing: 5) {
                            Text("BIGGEST POT")
                                .font(.system(size: 8, weight: .bold)).tracking(1.4).foregroundStyle(Palette.gold)
                            Text(hand.table.money(hand.table.pot)).font(.system(.title2, design: .rounded))
                        }
                    }
                    if recap.replayURL != nil {
                        Rectangle().fill(Palette.gold.opacity(0.6)).frame(height: 1)
                        Label("PLAY THE KEY HAND", systemImage: "arrow.up.right")
                            .font(.system(size: 9, weight: .bold)).tracking(1.3)
                    }
                }.foregroundStyle(.white).padding(18)
                    .background(LinearGradient(colors: [Palette.felt, Palette.green], startPoint: .topLeading, endPoint: .bottomTrailing),
                                in: RoundedRectangle(cornerRadius: 20))
            } else {
                stat("Biggest pot", "Not logged")
            }
            VStack(alignment: .leading, spacing: 6) {
                Eyebrow(text: "Top leak patched")
                Label(recap.topLeakPatched ?? "None yet", systemImage: recap.topLeakPatched == nil ? "scope" : "checkmark.seal.fill")
                    .font(.system(.title3, design: .serif)).foregroundStyle(Palette.green)
            }
            Divider()
            Label("river.mynk322.in", systemImage: "link")
                .font(.subheadline.weight(.semibold)).foregroundStyle(Palette.green)
        }.padding(28).frame(width: 390).background(Palette.canvas)
    }

    private func stat(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Eyebrow(text: label)
            Text(value).font(.system(.subheadline, design: .rounded, weight: .semibold))
                .foregroundStyle(Palette.ink).lineLimit(1).minimumScaleFactor(0.7)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}
