import SwiftUI
import UIKit

struct HandSharePayload: Identifiable {
    let id = UUID()
    let image: UIImage
    let url: URL

    @MainActor static func make(hand: SavedHand) -> HandSharePayload? {
        let hand = hand.decisionSnapshot
        guard let url = hand.replayURL else { return nil }
        let renderer = ImageRenderer(content: HandShareCard(hand: hand)
            .environment(\.colorScheme, .light).environment(\.dynamicTypeSize, .large))
        renderer.scale = 3 // Crisp 1170px-wide image, independent of screen size.
        guard let image = renderer.uiImage else { return nil }
        return .init(image: image, url: url)
    }
}

struct HandActivitySheet: UIViewControllerRepresentable {
    let payload: HandSharePayload
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: ["What would you do? Play this spot with River.", payload.image, payload.url], applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

/// Fixed-layout artwork avoids screenshots of app chrome or private journal data.
struct HandShareCard: View {
    let hand: SavedHand
    var body: some View {
        VStack(alignment: .leading, spacing: 25) {
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                Image(systemName: "suit.spade.fill").font(.system(size: 22))
                Text("river").font(.system(size: 32, weight: .semibold, design: .serif)).tracking(-1)
                Spacer()
                Text("THE HAND CLUB").font(.system(size: 9, weight: .bold)).tracking(1.6)
            }.foregroundStyle(Palette.green)
            VStack(alignment: .leading, spacing: 8) {
                Text("ONE SPOT. YOUR MOVE.").font(.system(size: 10, weight: .bold)).tracking(2).foregroundStyle(Palette.muted)
                Text("What would\nyou do?").font(.system(size: 49, design: .serif)).lineSpacing(-3).foregroundStyle(Palette.ink)
            }
            VStack(alignment: .leading, spacing: 19) {
                HStack {
                    Text("\(hand.table.street.title.uppercased()) · \(hand.table.heroPosition)")
                    Spacer()
                    Text("\(hand.table.activeOpponents + 1) IN HAND")
                }.font(.system(size: 9, weight: .bold)).tracking(1.1).foregroundStyle(.white.opacity(0.7))
                HStack(spacing: 16) {
                    VStack(alignment: .leading, spacing: 9) {
                        Text("YOUR CARDS").font(.system(size: 8, weight: .bold)).tracking(1.3).foregroundStyle(Palette.gold)
                        HStack(spacing: 6) {
                            ForEach(Array(hand.table.hero.enumerated()), id: \.offset) { _, card in PlayingCardView(card: card, width: 49) }
                        }
                    }
                    Spacer()
                    VStack(alignment: .trailing, spacing: 7) {
                        Text("POT").font(.system(size: 8, weight: .bold)).tracking(1.4).foregroundStyle(Palette.gold)
                        Text(hand.table.money(hand.table.engineState?.pot ?? hand.table.pot)).font(.system(size: 28, weight: .medium, design: .rounded)).foregroundStyle(.white)
                        Text("\(hand.table.money(hand.table.engineState?.toCall ?? hand.table.toCall)) to call").font(.system(size: 11)).foregroundStyle(.white.opacity(0.75))
                    }
                }
                Rectangle().fill(.white.opacity(0.15)).frame(height: 1)
                if hand.table.street == .preflop {
                    Text("PREFLOP · THE BOARD IS STILL TO COME").font(.system(size: 9, weight: .medium)).tracking(0.8).foregroundStyle(.white.opacity(0.7)).padding(.vertical, 16)
                } else {
                    HStack(spacing: 8) {
                        ForEach(Array(hand.table.board.prefix(hand.table.street.cardCount).enumerated()), id: \.offset) { _, card in PlayingCardView(card: card, width: 46) }
                    }
                }
            }.padding(22).background(LinearGradient(colors: [Palette.felt, Palette.green], startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 22))
            HStack(alignment: .top, spacing: 14) {
                Image(systemName: "sparkle").font(.system(size: 21)).foregroundStyle(Palette.gold).padding(.top, 3)
                VStack(alignment: .leading, spacing: 8) {
                    Text("RIVER’S CALL").font(.system(size: 9, weight: .bold)).tracking(1.6).foregroundStyle(Palette.muted)
                    Text(hand.advice?.title(at: hand.table) ?? "No active decision").font(.system(size: 29, design: .serif)).foregroundStyle(Palette.green)
                    Text("A study prompt, not a solver verdict.").font(.system(size: 10)).foregroundStyle(Palette.muted)
                }
            }
            Rectangle().fill(Palette.gold.opacity(0.65)).frame(height: 1)
            HStack {
                Text("PLAY THIS SPOT. COMPARE YOUR LINE.").font(.system(size: 8, weight: .bold)).tracking(1)
                Spacer()
                Image(systemName: "arrow.up.right")
            }.foregroundStyle(Palette.green)
        }.padding(28).frame(width: 390).background(Palette.canvas)
    }
}
