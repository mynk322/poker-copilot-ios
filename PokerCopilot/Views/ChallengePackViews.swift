import SwiftUI

struct ToughestPackLink: View {
    let hands: [SavedHand]

    var body: some View {
        let top = ChallengePack.toughest(hands)
        if let url = ChallengePack.url(for: top) {
            ShareLink(item: url, subject: Text("Beat My Pack")) {
                Label("Share Top \(top.count) Toughest Spot\(top.count == 1 ? "" : "s")", systemImage: "square.and.arrow.up")
                    .frame(maxWidth: .infinity, minHeight: 36, alignment: .leading)
            }.font(.subheadline.weight(.semibold)).buttonStyle(.bordered).tint(Palette.green)
        }
    }
}

struct ChallengePackPicker: View {
    @Environment(\.dismiss) private var dismiss
    let hands: [SavedHand]
    @State private var selected: [UUID] = []

    var body: some View {
        let playable = hands.filter(\.canChallenge)
        let picked = selected.compactMap { id in playable.first { $0.id == id } }
        NavigationStack {
            List {
                Section {
                    ForEach(playable) { hand in
                        let isSelected = selected.contains(hand.id)
                        Button {
                            if isSelected { selected.removeAll { $0 == hand.id } }
                            else { selected.append(hand.id) }
                        } label: {
                            HStack {
                                SavedHandRow(hand: hand)
                                Spacer()
                                Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                                    .font(.title3).foregroundStyle(Palette.green)
                            }
                        }
                        .disabled(!isSelected && selected.count >= ChallengePack.limit)
                        .accessibilityAddTraits(isSelected ? .isSelected : [])
                        .listRowBackground(Color.white)
                    }
                } header: {
                    Text("\(picked.count) of \(ChallengePack.limit) selected")
                } footer: {
                    Text("A pack is exactly \(ChallengePack.limit) hands. The link shows your cards, the board up to that street, bet sizes, opponent styles and stacks, and your recorded play. Names, notes and results stay private. Hands without a playable decision are not listed.")
                }
            }.scrollContentBackground(.hidden).background(Palette.canvas)
                .safeAreaInset(edge: .bottom) {
                    if let url = ChallengePack.url(for: picked) {
                        ShareLink(item: url, subject: Text("Beat My Pack")) {
                            Label("Share pack", systemImage: "square.and.arrow.up")
                                .frame(maxWidth: .infinity, minHeight: 36)
                        }.buttonStyle(.borderedProminent).tint(Palette.green).padding(.horizontal, 22).padding(.vertical, 12)
                            .background(Palette.canvas)
                    }
                }
                .navigationTitle("Beat My Pack").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } } }
        }
    }
}
