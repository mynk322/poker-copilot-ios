import PokerEngine
import SwiftUI

/// One line in, a checked preview, one tap to put it on the table.
struct QuickEntryBar: View {
    @EnvironmentObject private var store: TableStore
    @State private var text = ""
    @FocusState private var focused: Bool

    private var outcome: Result<(spot: QuickSpot, table: TableState), Error>? {
        guard !text.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
        return Result {
            let spot = try QuickSpot.parse(text, bigBlind: store.table.bigBlind)
            return (spot, try store.table.applying(spot))
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: "text.cursor").foregroundStyle(Palette.green)
                TextField("AsKd BTN, flop Kc8c8h, pot 24, call 8", text: $text)
                    .font(.system(size: 14))
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .keyboardType(.asciiCapable).submitLabel(.done)
                    .focused($focused)
                    .accessibilityLabel("Quick hand entry").accessibilityIdentifier("quick-entry")
                if !text.isEmpty {
                    Button { text = "" } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(Palette.muted) }
                        .accessibilityLabel("Clear quick entry")
                }
            }
            .padding(14).background(.white, in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(Palette.line, lineWidth: 1))

            switch outcome {
            case nil:
                Text("Cards, position, board, pot, call, stack and “vs” a player type.")
                    .font(.system(size: 11)).foregroundStyle(Palette.muted)
            case let .failure(error):
                Label(error.localizedDescription, systemImage: "exclamationmark.circle")
                    .font(.system(size: 12)).foregroundStyle(Palette.red).accessibilityIdentifier("quick-entry-error")
            case let .success(value):
                preview(value.spot, value.table)
            }
        }
    }

    private func preview(_ spot: QuickSpot, _ table: TableState) -> some View {
        let game = table.engineState
        let opponents = table.players.filter(\.isInHand)
        return VStack(alignment: .leading, spacing: 8) {
            Text("\((spot.hero.cards.map(\.prettyDescription)).joined(separator: " ")) · \(table.heroPosition) · \(table.street.title) \(spot.board.map(\.prettyDescription).joined(separator: " "))")
                .font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.ink)
            Text("Pot \(table.money(game?.pot ?? table.pot)) · To call \(table.money(game?.toCall ?? table.toCall)) · Stack \(table.money(table.heroStack))")
            if let note = table.clampedPotNote(for: spot) {
                Label(note, systemImage: "info.circle")
                    .fontWeight(.semibold)
                    .foregroundStyle(Palette.ink)
                    .padding(8)
                    .background(Palette.gold.opacity(0.22), in: RoundedRectangle(cornerRadius: 8))
                    .accessibilityIdentifier("quick-entry-pot-clamp-note")
            }
            Text(opponents.count == 1 ? "vs \(opponents[0].name) · \(opponents[0].style.rawValue)" : "vs \(opponents.count) opponents")
            if opponents.count > 1, let bettor = opponents.first(where: { $0.committed != nil }) {
                Text("No “vs” given, so \(bettor.name) is taken to have bet.")
            }
            Button {
                store.apply(table)
                text = ""
                focused = false
            } label: {
                Text("Apply to table").font(.system(size: 13, weight: .semibold)).frame(maxWidth: .infinity).padding(.vertical, 11)
                    .foregroundStyle(.white).background(Palette.green, in: Capsule())
            }.buttonStyle(.plain).accessibilityIdentifier("quick-entry-apply")
        }
        .font(.system(size: 12)).foregroundStyle(Palette.muted)
        .padding(14).frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.green.opacity(0.07), in: RoundedRectangle(cornerRadius: 14))
        .accessibilityElement(children: .contain).accessibilityIdentifier("quick-entry-preview")
    }
}
