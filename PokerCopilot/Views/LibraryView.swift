import SwiftUI

struct LibraryView: View {
    @EnvironmentObject private var store: TableStore
    @State private var restore: SavedHand?
    var body: some View {
        NavigationStack {
            Group {
                if store.saved.isEmpty {
                    ContentUnavailableView("Worth another look", systemImage: "bookmark", description: Text("Save a hand from your table to build a personal library. Your cards, bets, and player profiles stay together."))
                } else {
                    List {
                        Section {
                            Text("Your decisions. A little clearer each time.").font(.system(size: 23, design: .serif)).listRowBackground(Color.clear).listRowSeparator(.hidden)
                        }
                        ForEach(store.saved) { hand in
                            Button { restore = hand } label: {
                                HStack(spacing: 14) {
                                    HStack(spacing: 4) {
                                        ForEach(0..<2) { index in PlayingCardView(card: hand.table.hero[index], width: 34) }
                                    }
                                    VStack(alignment: .leading, spacing: 6) {
                                        Text("\(hand.table.street.title) · \(hand.table.money(hand.table.pot)) pot").font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.ink)
                                        Text(hand.date, format: .dateTime.month(.abbreviated).day().hour().minute()).font(.caption).foregroundStyle(Palette.muted)
                                    }
                                    Spacer()
                                    Image(systemName: "arrow.up.left").font(.caption).foregroundStyle(Palette.muted)
                                }.padding(.vertical, 7)
                            }.listRowBackground(Color.white)
                        }.onDelete { store.saved.remove(atOffsets: $0) }
                    }.scrollContentBackground(.hidden)
                }
            }.background(Palette.canvas).navigationTitle("Saved hands")
                .confirmationDialog("Restore this hand?", isPresented: Binding(get: { restore != nil }, set: { if !$0 { restore = nil } }), titleVisibility: .visible) {
                    Button("Restore to table") { if let restore { store.table = restore.table }; restore = nil }
                } message: { Text("This replaces your current unsaved table. Saved hands are kept.") }
        }
    }
}

struct LearnView: View {
    private let rankings: [(String, String)] = [
        ("Royal flush", "A K Q J 10, all the same suit"),
        ("Straight flush", "Five consecutive cards of one suit"),
        ("Four of a kind", "Four cards of the same rank"),
        ("Full house", "Three of a kind plus a pair"),
        ("Flush", "Five cards of one suit"),
        ("Straight", "Five consecutive cards; ace can be high or low"),
        ("Three of a kind", "Three cards of the same rank"),
        ("Two pair", "Two different pairs"),
        ("One pair", "Two cards of the same rank"),
        ("High card", "Your highest card when no hand above applies")
    ]
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    Eyebrow(text: "A little knowledge. A better decision.")
                    Text("Know your edge.").font(.system(size: 34, design: .serif))
                    PaperPanel {
                        VStack(alignment: .leading, spacing: 12) {
                            Label("Pot odds, simply", systemImage: "chart.pie").font(.headline).foregroundStyle(Palette.green)
                            Text("Call ÷ (pot + call)").font(.system(size: 25, design: .serif))
                            Text("If there is $80 in the pot and it costs $20 to call, you need 20% equity to break even on a call, ignoring future bets and rake.").font(.subheadline).foregroundStyle(Palette.muted).lineSpacing(4)
                        }
                    }
                    PaperPanel {
                        VStack(alignment: .leading, spacing: 15) {
                            Eyebrow(text: "Hand rankings · strongest first")
                            ForEach(Array(rankings.enumerated()), id: \.offset) { index, item in
                                HStack(alignment: .top, spacing: 12) {
                                    Text(String(format: "%02d", index + 1)).font(.system(size: 12, weight: .medium, design: .monospaced)).foregroundStyle(Palette.gold).frame(width: 22)
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text(item.0).font(.system(size: 15, weight: .semibold))
                                        Text(item.1).font(.system(size: 12)).foregroundStyle(Palette.muted)
                                    }
                                }
                            }
                        }
                    }
                    Text("In Texas Hold’em, make the best five-card hand from your two hole cards and five community cards. You can use both, one, or neither hole card.").font(.subheadline).foregroundStyle(Palette.muted).lineSpacing(4)
                    Text("Play thoughtfully. Set limits before you sit down, and never chase losses.").font(.footnote).foregroundStyle(Palette.muted)
                }.padding(24).frame(maxWidth: 600).frame(maxWidth: .infinity)
            }.background(Palette.canvas).navigationTitle("Playbook").navigationBarTitleDisplayMode(.inline)
        }
    }
}
