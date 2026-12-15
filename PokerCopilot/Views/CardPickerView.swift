import SwiftUI

struct CardPickerView: View {
    @EnvironmentObject private var store: TableStore
    @Environment(\.dismiss) private var dismiss
    let isHero: Bool
    let initialIndex: Int
    @State private var cards: [PlayingCard?] = []
    @State private var selected = 0
    @State private var suit = "s"
    private var usedElsewhere: Set<PlayingCard> {
        Set((isHero ? store.table.board : store.table.hero).compactMap { $0 })
    }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    VStack(alignment: .leading, spacing: 8) {
                        Eyebrow(text: isHero ? "Two cards. Every possibility." : "Build the board")
                        Text(isHero ? "Your hole cards" : "Community cards").font(.system(size: 32, design: .serif)).foregroundStyle(Palette.ink)
                        Text("Choose a slot, then a card. Cards already in play are unavailable.").font(.system(size: 13)).foregroundStyle(Palette.muted).lineSpacing(3)
                    }
                    HStack(spacing: 10) {
                        ForEach(cards.indices, id: \.self) { index in
                            Button { selected = index } label: {
                                VStack(spacing: 10) {
                                    PlayingCardView(card: cards[index], width: isHero ? 67 : 48)
                                        .background(Palette.green, in: RoundedRectangle(cornerRadius: 9))
                                        .overlay(RoundedRectangle(cornerRadius: 11).stroke(selected == index ? Palette.gold : .clear, lineWidth: 3).padding(-4))
                                    Text(isHero ? "CARD \(index + 1)" : ["FLOP", "FLOP", "FLOP", "TURN", "RIVER"][index]).font(.system(size: 8, weight: .bold)).foregroundStyle(Palette.muted)
                                }
                            }.buttonStyle(.plain).accessibilityLabel("Select \(isHero ? "hole" : "board") card \(index + 1), \(cards[index]?.spoken ?? "empty")")
                        }
                        Spacer(minLength: 0)
                    }.padding(.vertical, 8)
                    HStack(spacing: 8) {
                        ForEach(["s", "h", "d", "c"], id: \.self) { value in
                            let card = PlayingCard(rank: "A", suit: value)
                            Button { suit = value } label: {
                                Text(card.symbol).font(.system(size: 27)).frame(maxWidth: .infinity).padding(.vertical, 11)
                                    .foregroundStyle(suit == value ? .white : (card.isRed ? Palette.red : Palette.green))
                                    .background(suit == value ? Palette.green : .white, in: RoundedRectangle(cornerRadius: 13))
                            }.accessibilityLabel(["s": "Spades", "h": "Hearts", "d": "Diamonds", "c": "Clubs"][value] ?? value)
                        }
                    }
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 5), spacing: 12) {
                        ForEach(PlayingCard.ranks, id: \.self) { rank in
                            let card = PlayingCard(rank: rank, suit: suit)
                            let taken = usedElsewhere.contains(card) || cards.enumerated().contains { $0.offset != selected && $0.element == card }
                            Button {
                                guard cards.indices.contains(selected) else { return }
                                cards[selected] = card
                                if let next = cards.indices.first(where: { $0 > selected && cards[$0] == nil }) { selected = next }
                            } label: {
                                PlayingCardView(card: card, width: 51).opacity(taken ? 0.2 : 1)
                            }.disabled(taken).buttonStyle(.plain).accessibilityLabel(card.spoken + (taken ? ", already in play" : ""))
                        }
                    }
                    Button { if cards.indices.contains(selected) { cards[selected] = nil } } label: {
                        Label("Clear selected card", systemImage: "delete.left").font(.system(size: 14, weight: .medium))
                    }.disabled(!cards.indices.contains(selected) || cards[selected] == nil)
                    PrimaryButton(title: "Use these cards", icon: "checkmark") { commit() }
                }.padding(24)
            }.background(Palette.canvas)
                .navigationTitle(isHero ? "Your hand" : "The board").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) { Button("Done") { commit() }.fontWeight(.semibold) }
                }
        }
        .onAppear { cards = isHero ? store.table.hero : store.table.board; selected = initialIndex }
    }
    private func commit() {
        if isHero { store.table.hero = cards }
        else {
            store.table.board = cards
            if let last = cards.lastIndex(where: { $0 != nil }) {
                store.table.street = last == 4 ? .river : last == 3 ? .turn : .flop
            } else { store.table.street = .preflop }
        }
        store.table.isExample = false
        dismiss()
    }
}
