import SwiftUI
import UIKit

struct SessionSharePayload: Identifiable {
    let id = UUID()
    let image: UIImage?
    let text: String
    let url: URL?

    @MainActor static func make(session: PokerSession, hands: [SavedHand]) -> SessionSharePayload {
        let recap = SessionRecapSummary(session: session, hands: hands)
        let renderer = ImageRenderer(content: SessionShareCard(recap: recap)
            .environment(\.colorScheme, .light).environment(\.dynamicTypeSize, .large))
        renderer.scale = 3

        var lines = [
            "River session recap · \(session.stakes) · \(session.currency)",
            "\(session.money(session.net, signed: true)) net P&L"
        ]
        if let duration = session.durationLabel { lines.append(duration) }
        if let match = recap.adviceMatchPercent { lines.append("\(match)% advice match") }
        if recap.replayURL != nil { lines.append("Play the key hand with River.") }
        return .init(image: renderer.uiImage, text: lines.joined(separator: " · "), url: recap.replayURL)
    }
}

struct SessionActivitySheet: UIViewControllerRepresentable {
    let payload: SessionSharePayload

    func makeUIViewController(context: Context) -> UIActivityViewController {
        var items: [Any] = [payload.text]
        if let image = payload.image { items.append(image) }
        if let url = payload.url { items.append(url) }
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
                        stat("Buy-in", session.money(session.buyIn))
                        stat("Cash-out", session.money(session.cashOut))
                    }
                    GridRow {
                        stat("Duration", session.durationLabel ?? "Not logged")
                        stat("Advice match", recap.adviceMatchPercent.map { "\($0)%" } ?? "Not reviewed")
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
                            Text(recap.replayURL == nil ? "BIGGEST POT" : "KEY HAND · POT")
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
            }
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
