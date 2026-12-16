import AVFoundation
import CardVision
import ImageIO
import PhotosUI
import SwiftUI
import UIKit

private struct ReviewedScan {
    let result: ScanResult
    let preview: UIImage
}

struct ScanView: View {
    @EnvironmentObject private var store: TableStore
    @Environment(\.dismiss) private var dismiss
    @State private var photo: PhotosPickerItem?
    @State private var review: ReviewedScan?
    @State private var isScanning = false
    @State private var camera = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Group {
                if let review {
                    ScanReviewView(result: review.result, preview: review.preview, onApply: { dismiss() }, onRetry: { self.review = nil; photo = nil })
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 24) {
                            Image(systemName: "viewfinder").font(.system(size: 52, weight: .ultraLight)).foregroundStyle(Palette.green).padding(.top, 20)
                            Eyebrow(text: "From photo to possibility")
                            Text("Bring your table\ninto focus.").font(.system(size: 37, design: .serif)).foregroundStyle(Palette.ink)
                            Text("Keep the board in a row above your two hole cards. Use a clear, level photo with every card corner visible.").font(.subheadline).foregroundStyle(Palette.muted).lineSpacing(5)
                            PaperPanel {
                                VStack(alignment: .leading, spacing: 15) {
                                    Label("On your device. Never uploaded.", systemImage: "lock").font(.system(size: 13, weight: .semibold))
                                    Label("You confirm every card before it’s used.", systemImage: "checkmark.circle").font(.system(size: 13))
                                    Label("Manual entry is always available.", systemImage: "hand.tap").font(.system(size: 13))
                                }.foregroundStyle(Palette.green)
                            }
                            if isScanning {
                                HStack(spacing: 12) { ProgressView(); Text("Reading the table…").font(.subheadline) }.padding(.vertical)
                            } else {
                                PhotosPicker(selection: $photo, matching: .images) {
                                    HStack { Text("Choose a table photo"); Spacer(); Image(systemName: "photo") }.font(.system(size: 15, weight: .semibold)).padding(18).foregroundStyle(.white).background(Palette.green, in: RoundedRectangle(cornerRadius: 15))
                                }
                                if TableCameraCapture.isAvailable {
                                    Button { requestCamera() } label: { Label("Take a photo", systemImage: "camera").font(.system(size: 15, weight: .semibold)).frame(maxWidth: .infinity).padding(12) }
                                }
                            }
                            if let error { Text(error).font(.footnote).foregroundStyle(Palette.red) }
                            Text("Player count is an estimate of visible people, not a count of active seats. Glare, hidden cards, or nonstandard designs can cause mistakes.").font(.footnote).foregroundStyle(Palette.muted).lineSpacing(3)
                        }.padding(24)
                    }.background(Palette.canvas)
                }
            }
            .navigationTitle("Scan the table").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
        }
        .task(id: photo) {
            guard let photo else { return }
            isScanning = true
            error = nil
            defer { isScanning = false }
            do {
                guard let data = try await photo.loadTransferable(type: Data.self) else { throw ScanError.invalidImage }
                async let scan = TableScanner().scan(data: data)
                async let preview = Self.makePreview(data)
                let (result, thumbnail) = try await (scan, preview)
                try Task.checkCancellation()
                guard let thumbnail else { throw ScanError.invalidImage }
                review = ReviewedScan(result: result, preview: UIImage(cgImage: thumbnail))
            } catch {
                if !Task.isCancelled { self.error = "This photo couldn’t be read. Try a clearer photo or enter your cards manually."; self.photo = nil }
            }
        }
        .fullScreenCover(isPresented: $camera) {
            TableCameraCapture(onCapture: { scan in
                camera = false
                switch scan {
                case let .success(value): review = ReviewedScan(result: value.scan, preview: value.photo)
                case .failure: error = "The photo couldn’t be read. Try the photo library or manual entry."
                }
            }, onCancel: { camera = false })
        }
    }

    nonisolated private static func makePreview(_ data: Data) async -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 1600
        ] as CFDictionary)
    }

    private func requestCamera() {
        Task {
            let allowed = await AVCaptureDevice.requestAccess(for: .video)
            if allowed { camera = true }
            else { error = "Camera access is off. Enable River’s camera in Settings, or choose a photo instead." }
        }
    }
}

private struct ScanCardSlot: Identifiable { let isHero: Bool; let index: Int; var id: String { "\(isHero)-\(index)" } }

struct ScanReviewView: View {
    @EnvironmentObject private var store: TableStore
    let result: ScanResult
    let preview: UIImage
    var onApply: () -> Void
    var onRetry: () -> Void
    @State private var hero: [PlayingCard?] = [nil, nil]
    @State private var board: [PlayingCard?] = Array(repeating: nil, count: 5)
    @State private var editing: ScanCardSlot?
    @State private var usePlayerCount = false
    @State private var players = 2
    private var uncertain: [CardDetection] { (result.holeCards + result.board).filter { $0.issue != nil } + result.unassignedCards }
    private var selectedCards: [PlayingCard] { (hero + board).compactMap { $0 } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Eyebrow(text: "One last look")
                Text("You’re in control.").font(.system(size: 32, design: .serif))
                Text("Check every card and its position. Tap to correct or clear it. Nothing changes on your table until you confirm.").font(.subheadline).foregroundStyle(Palette.muted).lineSpacing(4)
                Image(uiImage: preview)
                    .resizable().scaledToFit()
                    .frame(maxWidth: .infinity, maxHeight: 360)
                    .background(Palette.line.opacity(0.4))
                    .clipShape(RoundedRectangle(cornerRadius: 14))
                    .accessibilityLabel("Original table photo")
                cardRow("Your hand", cards: hero, isHero: true)
                cardRow("The board", cards: board, isHero: false)
                if !uncertain.isEmpty {
                    PaperPanel {
                        VStack(alignment: .leading, spacing: 10) {
                            Label("Needs your attention", systemImage: "exclamationmark.circle").font(.subheadline.bold()).foregroundStyle(Palette.red)
                            Text("Uncertain cards and unclear positions were not filled automatically. Confirm their identities from your photo and place them manually.").font(.footnote).foregroundStyle(Palette.muted)
                            ForEach(Array(uncertain.enumerated()), id: \.offset) { _, detection in
                                Text(detection.card.map { "Possible \($0.rank.rawValue)\($0.suit.rawValue) · verify before adding" } ?? "Unreadable card · enter manually").font(.footnote)
                            }
                        }
                    }
                }
                if let estimate = result.playerCount {
                    PaperPanel {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("\(estimate.count) visible people detected").font(.subheadline.bold())
                            Text("The photographer or off-frame players may be missing; spectators may be counted. Confirm the actual total, including you.").font(.footnote).foregroundStyle(Palette.muted)
                            Toggle("Update table player count", isOn: $usePlayerCount).font(.subheadline)
                            if usePlayerCount { Stepper("\(players) players including you", value: $players, in: 2...9).font(.subheadline) }
                        }
                    }
                }
                if selectedCards.isEmpty {
                    Text("No usable cards yet. Add cards manually above, or try a clearer photo.").font(.footnote).foregroundStyle(Palette.red)
                }
                PrimaryButton(title: "Confirm & replace table cards", icon: "checkmark") {
                    let last = board.lastIndex(where: { $0 != nil })
                    store.updateTable {
                        $0.hero = hero
                        $0.board = board
                        $0.setStreet(last == 4 ? .river : last == 3 ? .turn : last != nil ? .flop : .preflop)
                        if usePlayerCount { $0.setPlayerCount(players) }
                        $0.isExample = false
                    }
                    onApply()
                }.disabled(selectedCards.isEmpty || Set(selectedCards).count != selectedCards.count).opacity(selectedCards.isEmpty ? 0.5 : 1)
                Button("Try another photo", action: onRetry).font(.subheadline).frame(maxWidth: .infinity)
                Text("This replaces your current hole cards and board, including empty slots. If the street changes, its call amount and actions reset; your pot and stack stay unchanged.").font(.footnote).foregroundStyle(Palette.muted)
            }.padding(24)
        }.background(Palette.canvas)
            .onAppear {
                var seen = Set<PlayingCard>()
                hero = fill(result.holeCards, count: 2, seen: &seen)
                board = fill(result.board, count: 5, seen: &seen)
                players = max(2, min(9, result.playerCount?.count ?? store.table.players.count + 1))
            }
            .sheet(item: $editing) { slot in
                let current = slot.isHero ? hero[slot.index] : board[slot.index]
                ScanCardEditor(current: current, blocked: Set(selectedCards.filter { $0 != current })) { card in
                    if slot.isHero { hero[slot.index] = card } else { board[slot.index] = card }
                }
            }
    }
    private func fill(_ detections: [CardDetection], count: Int, seen: inout Set<PlayingCard>) -> [PlayingCard?] {
        var slots = [PlayingCard?](repeating: nil, count: count)
        for (index, detection) in detections.prefix(count).enumerated() {
            guard detection.issue == nil, let card = detection.card else { continue }
            let mapped = PlayingCard(rank: card.rank.rawValue, suit: card.suit.rawValue)
            if seen.insert(mapped).inserted { slots[index] = mapped }
        }
        return slots
    }
    private func cardRow(_ title: String, cards: [PlayingCard?], isHero: Bool) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Eyebrow(text: title)
            HStack(spacing: 9) {
                ForEach(cards.indices, id: \.self) { index in
                    Button { editing = ScanCardSlot(isHero: isHero, index: index) } label: {
                        PlayingCardView(card: cards[index], width: 49).background(Palette.green, in: RoundedRectangle(cornerRadius: 9))
                    }.buttonStyle(.plain).accessibilityLabel("Edit \(title) card \(index + 1), \(cards[index]?.spoken ?? "empty")")
                }
            }
        }
    }
}

private struct ScanCardEditor: View {
    @Environment(\.dismiss) private var dismiss
    let current: PlayingCard?
    let blocked: Set<PlayingCard>
    var onChoose: (PlayingCard?) -> Void
    @State private var suit: String

    init(current: PlayingCard?, blocked: Set<PlayingCard>, onChoose: @escaping (PlayingCard?) -> Void) {
        self.current = current
        self.blocked = blocked
        self.onChoose = onChoose
        _suit = State(initialValue: current?.suit ?? "s")
    }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 22) {
                    Picker("Suit", selection: $suit) {
                        Text("♠ Spades").tag("s"); Text("♥ Hearts").tag("h"); Text("♦ Diamonds").tag("d"); Text("♣ Clubs").tag("c")
                    }.pickerStyle(.segmented)
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 5), spacing: 14) {
                        ForEach(PlayingCard.ranks, id: \.self) { rank in
                            let card = PlayingCard(rank: rank, suit: suit)
                            Button { onChoose(card); dismiss() } label: {
                                PlayingCardView(card: card, width: 50)
                                    .opacity(blocked.contains(card) ? 0.2 : 1)
                                    .overlay {
                                        if card == current {
                                            RoundedRectangle(cornerRadius: 9).strokeBorder(Palette.gold, lineWidth: 3)
                                        }
                                    }
                            }.buttonStyle(.plain).disabled(blocked.contains(card))
                                .accessibilityLabel(card.spoken)
                                .accessibilityAddTraits(card == current ? .isSelected : [])
                        }
                    }
                    Button("Clear this slot", role: .destructive) { onChoose(nil); dismiss() }
                }.padding(24)
            }.background(Palette.canvas).navigationTitle("Correct card").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }.presentationDetents([.medium, .large])
    }
}
