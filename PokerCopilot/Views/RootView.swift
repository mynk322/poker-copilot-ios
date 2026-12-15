import SwiftUI

struct RootView: View {
    var body: some View {
        TabView {
            TableView().tabItem { Label("Table", systemImage: "suit.spade.fill") }
            LibraryView().tabItem { Label("Saved hands", systemImage: "bookmark") }
            LearnView().tabItem { Label("Playbook", systemImage: "book.closed") }
        }
        .toolbarBackground(Palette.canvas, for: .tabBar)
        .toolbarBackground(.visible, for: .tabBar)
    }
}

enum TableSheet: Identifiable {
    case setup, cards(Bool, Int), player(Int), scan
    var id: String {
        switch self {
        case .setup: "setup"
        case let .cards(hero, index): "cards-\(hero)-\(index)"
        case let .player(index): "player-\(index)"
        case .scan: "scan"
        }
    }
}

struct TableView: View {
    @EnvironmentObject private var store: TableStore
    @State private var sheet: TableSheet?
    @State private var resetConfirmation = false
    @State private var savedNotice = false

    var body: some View {
        NavigationStack {
            ScrollView(showsIndicators: false) {
                VStack(spacing: 22) {
                    header
                    HStack(alignment: .center) {
                        VStack(alignment: .leading, spacing: 6) {
                            Eyebrow(text: "Your next move, clearer.")
                            Text("At the table").font(.system(size: 33, weight: .regular, design: .serif)).foregroundStyle(Palette.ink)
                        }
                        Spacer()
                        Button { sheet = .setup } label: {
                            Image(systemName: "slider.horizontal.3").font(.system(size: 18)).frame(width: 46, height: 46).background(.white, in: Circle()).overlay(Circle().stroke(Palette.line, lineWidth: 1))
                        }.accessibilityLabel("Table setup")
                    }
                    VStack(spacing: 8) {
                        HStack(spacing: 4) {
                            ForEach(Street.allCases) { street in
                                Button { store.setStreet(street) } label: {
                                    Text(street.title).font(.system(size: 13, weight: .semibold)).frame(maxWidth: .infinity).padding(.vertical, 11)
                                        .foregroundStyle(store.table.street == street ? .white : Palette.muted)
                                        .background(store.table.street == street ? Palette.green : .clear, in: Capsule())
                                }.buttonStyle(.plain)
                            }
                        }.padding(4).background(Palette.line.opacity(0.45), in: Capsule())
                        PokerTableView(table: store.table, onBoard: { sheet = .cards(false, $0) }, onPlayer: { sheet = .player($0) })
                    }
                    heroPanel
                    amountsPanel
                    #if canImport(PokerEngine)
                    EngineAdvicePanel()
                    #else
                    AdvicePanel()
                    #endif
                    HStack {
                        Button { store.saveHand(); savedNotice = true } label: { Label("Save hand", systemImage: "bookmark").font(.system(size: 13, weight: .semibold)) }
                            .disabled(!store.table.hasCompleteCards)
                        Spacer()
                        Button("New hand", role: .destructive) { resetConfirmation = true }.font(.system(size: 13, weight: .semibold)).foregroundStyle(Palette.muted)
                    }.padding(.horizontal, 6)
                    Text("A study companion, not a guarantee. Use only where permitted.").font(.system(size: 11)).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
                }.padding(.horizontal, 22).padding(.top, 10).padding(.bottom, 26)
                .frame(maxWidth: 600)
                .frame(maxWidth: .infinity)
            }
            .background(Palette.canvas)
            .toolbar(.hidden, for: .navigationBar)
            .sheet(item: $sheet) { item in
                switch item {
                case .setup: TableSetupView()
                case let .cards(hero, index): CardPickerView(isHero: hero, initialIndex: index)
                case let .player(index): PlayerEditorView(index: index)
                case .scan:
                    #if canImport(CardVision)
                    ScanView()
                    #else
                    ScanPlaceholderView()
                    #endif
                }
            }
            .confirmationDialog("Start a new hand?", isPresented: $resetConfirmation, titleVisibility: .visible) {
                Button("Clear cards and bets", role: .destructive) { store.newHand() }
            } message: { Text("Your table and player profiles will stay. Save this hand first if you want to keep it.") }
            .alert("Hand saved", isPresented: $savedNotice) { Button("Done", role: .cancel) {} } message: { Text("Find it in Saved hands to review or restore later.") }
        }
    }

    private var header: some View {
        HStack(spacing: 8) {
            Image(systemName: "suit.spade.fill").font(.system(size: 20))
            Text("river").font(.system(size: 28, weight: .semibold, design: .serif)).tracking(-1)
            Text("POKER COPILOT").font(.system(size: 8, weight: .bold)).tracking(1.4).foregroundStyle(Palette.muted).padding(.leading, 4)
            Spacer()
            Button { sheet = .scan } label: {
                Image(systemName: "viewfinder").font(.system(size: 19)).frame(width: 44, height: 44)
            }.accessibilityLabel("Scan cards from a photo")
        }.foregroundStyle(Palette.green)
    }

    private var heroPanel: some View {
        HStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 7) {
                Eyebrow(text: "Your hand")
                Text(store.table.hero.compactMap { $0 }.count == 2 ? "Make it count." : "What are you holding?").font(.system(size: 20, design: .serif)).foregroundStyle(Palette.ink)
                Text("\(store.table.heroPosition) · \(store.table.activeOpponents + 1) in hand").font(.system(size: 12)).foregroundStyle(Palette.muted)
                if store.table.isExample { Text("PRACTICE HAND").font(.system(size: 8, weight: .bold)).tracking(1).foregroundStyle(Palette.green).padding(.horizontal, 8).padding(.vertical, 5).background(Palette.green.opacity(0.08), in: Capsule()) }
            }
            Spacer(minLength: 0)
            HStack(spacing: 7) {
                ForEach(0..<2) { index in
                    Button { sheet = .cards(true, index) } label: {
                        PlayingCardView(card: store.table.hero[index], width: 51)
                            .background(Palette.green, in: RoundedRectangle(cornerRadius: 9))
                    }.buttonStyle(.plain).accessibilityLabel("Your card \(index + 1): \(store.table.hero[index]?.spoken ?? "empty")")
                }
            }
        }.padding(.horizontal, 4)
    }

    private var amountsPanel: some View {
        Button { sheet = .setup } label: {
            HStack(spacing: 0) {
                amount("Pot", store.table.pot)
                Rectangle().fill(Palette.line).frame(width: 1, height: 30)
                amount("To call", store.table.toCall)
                Rectangle().fill(Palette.line).frame(width: 1, height: 30)
                amount("Your stack", store.table.heroStack)
            }.padding(.vertical, 17).background(.white, in: RoundedRectangle(cornerRadius: 18))
                .overlay(RoundedRectangle(cornerRadius: 18).stroke(Palette.line.opacity(0.6), lineWidth: 1))
        }.buttonStyle(.plain).accessibilityLabel("Edit pot, amount to call, and stack")
    }
    private func amount(_ title: String, _ value: Double) -> some View {
        VStack(spacing: 6) {
            Text(title.uppercased()).font(.system(size: 9, weight: .semibold)).tracking(1).foregroundStyle(Palette.muted)
            Text(store.table.money(value)).font(.system(size: 21, weight: .medium, design: .rounded)).foregroundStyle(Palette.ink).minimumScaleFactor(0.6).lineLimit(1)
        }.frame(maxWidth: .infinity)
    }
}

struct PokerTableView: View {
    let table: TableState
    var onBoard: (Int) -> Void
    var onPlayer: (Int) -> Void
    var body: some View {
        GeometryReader { geo in
            let size = geo.size
            ZStack {
                Ellipse().fill(Palette.green.opacity(0.06)).frame(width: size.width * 0.86, height: 245).offset(y: 9)
                Ellipse().fill(LinearGradient(colors: [Palette.felt, Palette.green], startPoint: .topLeading, endPoint: .bottomTrailing))
                    .overlay(Ellipse().strokeBorder(Palette.green, lineWidth: 7))
                    .overlay(Ellipse().strokeBorder(Palette.gold.opacity(0.35), lineWidth: 1).padding(12))
                    .frame(width: size.width * 0.88, height: 220)
                    .shadow(color: Palette.green.opacity(0.14), radius: 16, y: 10)
                VStack(spacing: 12) {
                    HStack(spacing: 5) {
                        Image(systemName: "circle.dotted").font(.system(size: 11))
                        Text("\(table.money(table.smallBlind)) / \(table.money(table.bigBlind)) · NL HOLD’EM").font(.system(size: 8, weight: .semibold)).tracking(1)
                    }.foregroundStyle(.white.opacity(0.6))
                    HStack(spacing: 5) {
                        ForEach(0..<5) { index in
                            Button { onBoard(index) } label: {
                                PlayingCardView(card: index < table.street.cardCount ? table.board[index] : nil, width: min(43, size.width * 0.116))
                                    .opacity(index < max(table.street.cardCount, 3) ? 1 : 0.4)
                            }.buttonStyle(.plain)
                                .accessibilityLabel("Board card \(index + 1): \(table.board[index]?.spoken ?? "empty")")
                        }
                    }
                    Text(table.street.cardCount == 0 ? "TAP TO ADD THE FLOP" : "\(table.street.title.uppercased()) · TAP CARDS TO EDIT").font(.system(size: 7, weight: .medium)).tracking(1.6).foregroundStyle(.white.opacity(0.5))
                }
                ForEach(Array(table.players.enumerated()), id: \.element.id) { index, player in
                    let point = seat(index: index, count: table.players.count, size: size)
                    Button { onPlayer(index) } label: {
                        VStack(spacing: 4) {
                            ZStack(alignment: .bottomTrailing) {
                                Circle().fill(Palette.canvas).frame(width: 39, height: 39).overlay(Circle().stroke(Palette.line, lineWidth: 1))
                                    .overlay(Text(String(player.name.prefix(1)).uppercased()).font(.system(size: 13, weight: .semibold)).foregroundStyle(Palette.green))
                                if table.dealerSeat == index + 1 { Text("D").font(.system(size: 8, weight: .bold)).foregroundStyle(Palette.green).frame(width: 16, height: 16).background(.white, in: Circle()).overlay(Circle().stroke(Palette.gold, lineWidth: 1)).offset(x: 4, y: 1) }
                            }
                            VStack(spacing: 2) {
                                Text(player.name).font(.system(size: 9, weight: .semibold)).lineLimit(1).foregroundStyle(Palette.ink)
                                Text(player.isInHand ? player.style.rawValue : "Folded").font(.system(size: 7)).foregroundStyle(Palette.muted)
                            }.padding(.horizontal, 5).padding(.vertical, 4).background(Palette.canvas, in: RoundedRectangle(cornerRadius: 6))
                        }.frame(width: 67)
                    }.buttonStyle(.plain).position(point).accessibilityLabel("\(player.name), \(player.style.rawValue), \(player.isInHand ? "in hand" : "folded"). Edit player")
                }
                HStack(spacing: 4) {
                    Circle().fill(Palette.green).frame(width: 5, height: 5)
                    Text("YOU").font(.system(size: 8, weight: .bold)).tracking(1)
                    if table.dealerSeat == 0 { Text("· D").font(.system(size: 8, weight: .bold)) }
                }.foregroundStyle(Palette.green).padding(.horizontal, 10).padding(.vertical, 6).background(Palette.canvas, in: Capsule()).position(x: size.width / 2, y: size.height - 19)
            }
        }.frame(height: 305)
    }

    private func seat(index: Int, count: Int, size: CGSize) -> CGPoint {
        // Leave the bottom of the ring open for the hero.
        let angle = count == 1 ? -Double.pi / 2 : Double.pi * 0.88 + Double(index) / Double(count - 1) * Double.pi * 1.24
        return CGPoint(x: size.width / 2 + cos(angle) * (size.width * 0.43), y: size.height / 2 + sin(angle) * 128)
    }
}

struct AdvicePanel: View {
    @EnvironmentObject private var store: TableStore
    var body: some View {
        PaperPanel {
            VStack(alignment: .leading, spacing: 12) {
                HStack { Eyebrow(text: "The next move"); Spacer(); Image(systemName: "sparkle").foregroundStyle(Palette.gold) }
                Text(store.table.isReady ? "Your edge starts here." : "Complete the picture.").font(.system(size: 25, design: .serif)).foregroundStyle(Palette.ink)
                Text(store.table.isReady ? "The advice engine is being connected. Your table is ready for analysis." : "Add your two cards, the board for this street, and at least one active opponent.").font(.system(size: 13)).foregroundStyle(Palette.muted).lineSpacing(4)
            }
        }
    }
}

struct ScanPlaceholderView: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            ContentUnavailableView("Card scanning is on its way", systemImage: "viewfinder", description: Text("You can enter every card manually now. Photo recognition will always ask you to confirm before changing your table."))
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }.presentationDetents([.medium])
    }
}
