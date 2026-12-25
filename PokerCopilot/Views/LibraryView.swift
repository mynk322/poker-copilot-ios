import SwiftUI

struct LibraryView: View {
    @EnvironmentObject private var store: TableStore
    @State private var showingSessions = false
    @State private var newSession: PokerSession?
    @State private var filter = SavedHandFilter()
    @State private var showingFilters = false
    @State private var buildingPack = false
    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("Library", selection: $showingSessions) {
                    Text("Hands").tag(false)
                    Text("Sessions").tag(true)
                }.pickerStyle(.segmented).padding(.horizontal, 22).padding(.vertical, 12)
                if showingSessions {
                    SessionLibraryView { newSession = PokerSession(currency: store.table.currency) }
                } else {
                    handsLibrary
                }
            }.background(Palette.canvas).navigationTitle(showingSessions ? "Sessions" : "Saved hands")
                .toolbar {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { newSession = PokerSession(currency: store.table.currency); showingSessions = true } label: {
                            Label("Log session", systemImage: "plus")
                        }
                    }
                }
                .sheet(item: $newSession) { SessionEditorView(session: $0) }
                .sheet(isPresented: $showingFilters) { SavedHandFiltersView(filter: $filter, hands: store.saved) }
                .sheet(isPresented: $buildingPack) {
                    ChallengePackPicker(hands: filter.isActive ? store.saved.filter(filter.predicate()) : store.saved)
                }
        }
    }

    private var handsLibrary: some View {
        let filteredHands = filter.isActive ? store.saved.filter(filter.predicate()) : store.saved
        return VStack(spacing: 0) {
            HStack(spacing: 10) {
                HStack {
                    Image(systemName: "magnifyingglass").foregroundStyle(Palette.muted)
                    TextField("Tags, position, street, cards…", text: $filter.query)
                        .font(.subheadline).autocorrectionDisabled().textInputAutocapitalization(.never)
                        .accessibilityLabel("Search saved hands")
                    if !filter.query.isEmpty {
                        Button { filter.query = "" } label: { Image(systemName: "xmark.circle.fill") }
                            .accessibilityLabel("Clear search")
                    }
                }.padding(12).background(.white, in: RoundedRectangle(cornerRadius: 14))
                Button { showingFilters = true } label: {
                    Image(systemName: "line.3.horizontal.decrease").font(.title3)
                        .overlay(alignment: .topTrailing) {
                            if filter.count > 0 { Circle().fill(Palette.gold).frame(width: 7, height: 7).offset(x: 5, y: -4) }
                        }.padding(13).background(.white, in: RoundedRectangle(cornerRadius: 14))
                }.accessibilityLabel("Filters\(filter.count > 0 ? ", \(filter.count) active" : "")")
            }.padding(.horizontal, 22).padding(.bottom, 8)
            if filter.isActive {
                HStack {
                    Text([filter.tag, filter.position, filter.street?.title].compactMap { $0 }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(Palette.green).lineLimit(2)
                    Spacer()
                    Button("Clear all") { filter = SavedHandFilter() }.font(.caption.weight(.semibold))
                }.padding(.horizontal, 22).padding(.bottom, 8)
            }
            List {
                Section {
                    PerformanceBreakdownCard(hands: filteredHands, sessions: store.sessions, isFiltered: filter.isActive)
                        .listRowInsets(EdgeInsets(top: 8, leading: 0, bottom: 12, trailing: 0))
                }.listRowBackground(Color.clear).listRowSeparator(.hidden)
                let playable = filteredHands.filter(\.canChallenge).count
                if playable > 0 {
                    Section("Beat My Pack · challenge a friend") {
                        if playable < ChallengePack.limit {
                            Text("A pack needs \(ChallengePack.limit) playable hands. \(filter.isActive ? "Your filters match" : "You have") \(playable).")
                                .font(.subheadline).foregroundStyle(Palette.muted)
                        } else {
                            ToughestPackLink(hands: filteredHands)
                            Button { buildingPack = true } label: {
                                Label("Choose 3 hands", systemImage: "checklist")
                                    .frame(maxWidth: .infinity, minHeight: 36, alignment: .leading)
                            }.font(.subheadline.weight(.semibold)).buttonStyle(.bordered).tint(Palette.green)
                        }
                    }.listRowBackground(Color.white)
                }
                Section {
                    if store.saved.isEmpty {
                        ContentUnavailableView("Worth another look", systemImage: "bookmark", description: Text("Save a hand from your table, then add tags and record your play."))
                            .listRowBackground(Color.clear)
                    } else if filteredHands.isEmpty {
                        ContentUnavailableView {
                            Label("No hands found", systemImage: "magnifyingglass")
                        } description: {
                            Text("Try another card or loosen your filters.")
                        } actions: {
                            Button("Clear search & filters") { filter = SavedHandFilter() }
                        }.listRowBackground(Color.clear)
                    }
                    ForEach(filteredHands) { hand in
                        NavigationLink { SavedHandDetailView(handID: hand.id) } label: { SavedHandRow(hand: hand) }
                            .listRowBackground(Color.white)
                    }.onDelete { offsets in
                        store.deleteHands(ids: Set(offsets.map { filteredHands[$0].id }))
                    }
                } header: {
                    Text("\(filteredHands.count) of \(store.saved.count) saved hands")
                }
            }.scrollContentBackground(.hidden).scrollDismissesKeyboard(.interactively)
                .contentMargins(.bottom, 100, for: .scrollContent)
        }
    }
}

private struct HandRankingGuideItem: Identifiable {
    let rank: Int
    let name: String
    let tag: String
    let summary: String
    let cards: [PlayingCard]
    let activeCount: Int
    let groupSplit: Int?

    var id: Int { rank }

    var beatsLabel: String {
        let beats = 10 - rank
        if beats == 0 { return "Baseline hand" }
        if beats == 9 { return "Beats all 9 hands below" }
        return "Beats \(beats) \(beats == 1 ? "hand" : "hands") below"
    }

    var strengthFraction: CGFloat {
        CGFloat(11 - rank) / 10.0
    }

    static let all: [HandRankingGuideItem] = [
        HandRankingGuideItem(
            rank: 1,
            name: "Royal flush",
            tag: "UNBEATABLE",
            summary: "A–K–Q–J–10 of the same suit. The strongest hand in poker; ties split the pot.",
            cards: [
                PlayingCard(rank: "A", suit: "s"),
                PlayingCard(rank: "K", suit: "s"),
                PlayingCard(rank: "Q", suit: "s"),
                PlayingCard(rank: "J", suit: "s"),
                PlayingCard(rank: "T", suit: "s")
            ],
            activeCount: 5,
            groupSplit: nil
        ),
        HandRankingGuideItem(
            rank: 2,
            name: "Straight flush",
            tag: "SUITED RUN",
            summary: "Five cards in order, all in one suit. Higher top card wins ties.",
            cards: [
                PlayingCard(rank: "9", suit: "h"),
                PlayingCard(rank: "8", suit: "h"),
                PlayingCard(rank: "7", suit: "h"),
                PlayingCard(rank: "6", suit: "h"),
                PlayingCard(rank: "5", suit: "h")
            ],
            activeCount: 5,
            groupSplit: nil
        ),
        HandRankingGuideItem(
            rank: 3,
            name: "Four of a kind",
            tag: "4 OF A KIND",
            summary: "Four cards of matching rank plus one kicker. Higher quads win, then kicker.",
            cards: [
                PlayingCard(rank: "Q", suit: "s"),
                PlayingCard(rank: "Q", suit: "h"),
                PlayingCard(rank: "Q", suit: "d"),
                PlayingCard(rank: "Q", suit: "c"),
                PlayingCard(rank: "9", suit: "s")
            ],
            activeCount: 4,
            groupSplit: nil
        ),
        HandRankingGuideItem(
            rank: 4,
            name: "Full house",
            tag: "TRIPS + PAIR",
            summary: "Three of a kind paired with a separate pair. Higher trips win, then higher pair.",
            cards: [
                PlayingCard(rank: "K", suit: "s"),
                PlayingCard(rank: "K", suit: "h"),
                PlayingCard(rank: "K", suit: "d"),
                PlayingCard(rank: "7", suit: "c"),
                PlayingCard(rank: "7", suit: "d")
            ],
            activeCount: 5,
            groupSplit: 3
        ),
        HandRankingGuideItem(
            rank: 5,
            name: "Flush",
            tag: "5 SAME SUIT",
            summary: "Any five cards of the same suit, not in sequence. Compare highest card down to the fifth.",
            cards: [
                PlayingCard(rank: "A", suit: "d"),
                PlayingCard(rank: "J", suit: "d"),
                PlayingCard(rank: "9", suit: "d"),
                PlayingCard(rank: "6", suit: "d"),
                PlayingCard(rank: "3", suit: "d")
            ],
            activeCount: 5,
            groupSplit: nil
        ),
        HandRankingGuideItem(
            rank: 6,
            name: "Straight",
            tag: "5 IN SEQUENCE",
            summary: "Five consecutive cards of mixed suits. Ace plays high (10–A) or low (A–5).",
            cards: [
                PlayingCard(rank: "T", suit: "c"),
                PlayingCard(rank: "9", suit: "d"),
                PlayingCard(rank: "8", suit: "h"),
                PlayingCard(rank: "7", suit: "s"),
                PlayingCard(rank: "6", suit: "c")
            ],
            activeCount: 5,
            groupSplit: nil
        ),
        HandRankingGuideItem(
            rank: 7,
            name: "Three of a kind",
            tag: "3 OF A KIND",
            summary: "Three cards of the same rank plus two kickers. Higher set wins, then kickers.",
            cards: [
                PlayingCard(rank: "8", suit: "s"),
                PlayingCard(rank: "8", suit: "h"),
                PlayingCard(rank: "8", suit: "d"),
                PlayingCard(rank: "K", suit: "c"),
                PlayingCard(rank: "4", suit: "s")
            ],
            activeCount: 3,
            groupSplit: nil
        ),
        HandRankingGuideItem(
            rank: 8,
            name: "Two pair",
            tag: "2 PAIRS",
            summary: "Two different pairs plus one kicker. Higher top pair wins, then second pair, then kicker.",
            cards: [
                PlayingCard(rank: "J", suit: "s"),
                PlayingCard(rank: "J", suit: "h"),
                PlayingCard(rank: "5", suit: "d"),
                PlayingCard(rank: "5", suit: "c"),
                PlayingCard(rank: "A", suit: "s")
            ],
            activeCount: 4,
            groupSplit: 2
        ),
        HandRankingGuideItem(
            rank: 9,
            name: "One pair",
            tag: "1 PAIR",
            summary: "Two cards of the same rank plus three kickers. Higher pair wins, then kickers.",
            cards: [
                PlayingCard(rank: "T", suit: "s"),
                PlayingCard(rank: "T", suit: "h"),
                PlayingCard(rank: "A", suit: "d"),
                PlayingCard(rank: "7", suit: "c"),
                PlayingCard(rank: "3", suit: "s")
            ],
            activeCount: 2,
            groupSplit: nil
        ),
        HandRankingGuideItem(
            rank: 10,
            name: "High card",
            tag: "HIGHEST CARD",
            summary: "When no hand above applies, your highest card plays—then the next highest.",
            cards: [
                PlayingCard(rank: "A", suit: "s"),
                PlayingCard(rank: "J", suit: "d"),
                PlayingCard(rank: "8", suit: "c"),
                PlayingCard(rank: "5", suit: "h"),
                PlayingCard(rank: "2", suit: "s")
            ],
            activeCount: 1,
            groupSplit: nil
        )
    ]
}

private struct GuidePlayingCardView: View {
    let card: PlayingCard
    let isActive: Bool

    var body: some View {
        let ink = card.isRed ? Palette.red : Palette.green
        ZStack {
            RoundedRectangle(cornerRadius: 8)
                .fill(isActive ? Color(red: 1.0, green: 0.992, blue: 0.97) : Color(red: 0.953, green: 0.949, blue: 0.918))
            RoundedRectangle(cornerRadius: 8)
                .strokeBorder(isActive ? Palette.gold : Palette.line, lineWidth: isActive ? 1.5 : 1)
            VStack(spacing: 0) {
                HStack {
                    VStack(alignment: .leading, spacing: -1) {
                        Text(card.rank == "T" ? "10" : card.rank)
                            .font(.system(size: card.rank == "T" ? 13 : 15, weight: .semibold, design: .serif))
                            .tracking(card.rank == "T" ? -0.5 : 0)
                        Text(card.symbol)
                            .font(.system(size: 10))
                    }
                    Spacer(minLength: 0)
                }
                Spacer(minLength: 0)
                HStack {
                    Spacer(minLength: 0)
                    Text(card.symbol)
                        .font(.system(size: 20))
                }
            }
            .padding(.horizontal, 5)
            .padding(.vertical, 4)
            .foregroundStyle(ink)
        }
        .frame(maxWidth: 52)
        .aspectRatio(50.0 / 70.0, contentMode: .fit)
        .shadow(color: .black.opacity(isActive ? 0.08 : 0.03), radius: isActive ? 3 : 1, y: isActive ? 2 : 1)
        .opacity(isActive ? 1 : 0.54)
        .offset(y: isActive ? -2 : 2)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(card.spoken)\(isActive ? "" : ", kicker")")
    }
}

private struct HandRankingCardRow: View {
    let item: HandRankingGuideItem
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 11) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) {
                    rankBadge
                    rankName.fixedSize()
                    Spacer(minLength: 4)
                    rankTag.fixedSize()
                }
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        rankBadge
                        rankName.fixedSize(horizontal: false, vertical: true)
                    }
                    rankTag.fixedSize(horizontal: false, vertical: true)
                }
            }

            HStack(spacing: 6) {
                ForEach(Array(item.cards.enumerated()), id: \.offset) { index, card in
                    if let split = item.groupSplit, index == split {
                        Spacer().frame(width: 4)
                    } else if item.activeCount < 5, index == item.activeCount {
                        Spacer().frame(width: 4)
                    }
                    GuidePlayingCardView(card: card, isActive: index < item.activeCount)
                }
            }
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 10)
            .padding(.vertical, 10)
            .background(
                LinearGradient(
                    colors: [Color(red: 0.953, green: 0.96, blue: 0.925), Color(red: 0.918, green: 0.933, blue: 0.878)],
                    startPoint: .top,
                    endPoint: .bottom
                ),
                in: RoundedRectangle(cornerRadius: 12)
            )
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.line.opacity(0.75), lineWidth: 1))

            Text(item.summary)
                .font(.subheadline)
                .foregroundStyle(Palette.muted)
                .lineSpacing(3)

            let strengthLayout = typeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
                : AnyLayout(HStackLayout(spacing: 10))
            strengthLayout {
                GeometryReader { proxy in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color(red: 0.9, green: 0.918, blue: 0.85))
                        Capsule()
                            .fill(LinearGradient(colors: [Palette.gold, Palette.green], startPoint: .leading, endPoint: .trailing))
                            .frame(width: max(8, proxy.size.width * item.strengthFraction))
                    }
                }
                .frame(height: 4)

                Text(item.beatsLabel)
                    .font(.caption2.weight(.medium))
                    .foregroundStyle(Palette.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(14)
        .background(.white, in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Palette.line.opacity(0.7), lineWidth: 1))
        .accessibilityElement(children: .combine)
    }

    private var rankBadge: some View {
        Text(String(format: "%02d", item.rank))
            .font(.system(.caption2, design: .monospaced).weight(.semibold))
            .foregroundStyle(Palette.green)
            .padding(.horizontal, 8).padding(.vertical, 3)
            .background(Color(red: 0.93, green: 0.945, blue: 0.9), in: Capsule())
            .fixedSize()
    }

    private var rankName: some View {
        Text(item.name).font(.system(.title3, design: .serif)).foregroundStyle(Palette.ink)
    }

    private var rankTag: some View {
        Text(item.tag).font(.system(.caption2, design: .rounded).weight(.semibold))
            .foregroundStyle(Palette.muted)
            .padding(.horizontal, 8).padding(.vertical, 4)
            .background(Color(red: 0.95, green: 0.957, blue: 0.918), in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Palette.line.opacity(0.75), lineWidth: 1))
    }
}

struct LearnView: View {
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    Eyebrow(text: "A little knowledge. A better decision.")
                    Text("Know your edge.").font(.system(size: 34, design: .serif))
                    QuickSprintCard()
                    PreflopChartCard()
                    DailyTrainerCard()
                    LeakDrillsCard()
                    PaperPanel {
                        VStack(alignment: .leading, spacing: 12) {
                            Label("Pot odds, simply", systemImage: "chart.pie").font(.headline).foregroundStyle(Palette.green)
                            Text("Call ÷ (pot + call)").font(.system(size: 25, design: .serif))
                            Text("If there is $80 in the pot and it costs $20 to call, you need 20% equity to break even on a call, ignoring future bets and rake.").font(.subheadline).foregroundStyle(Palette.muted).lineSpacing(4)
                        }
                    }

                    VStack(alignment: .leading, spacing: 14) {
                        VStack(alignment: .leading, spacing: 6) {
                            Eyebrow(text: "Keep this close")
                            Text("The hand hierarchy.")
                                .font(.system(.title2, design: .serif))
                                .foregroundStyle(Palette.ink)
                            Text("From the strongest five-card hand to the simplest. Highlighted cards make the hand; faded cards are kickers that break ties.")
                                .font(.subheadline)
                                .foregroundStyle(Palette.muted)
                                .lineSpacing(3)

                            let legendLayout = typeSize.isAccessibilitySize
                                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
                                : AnyLayout(HStackLayout(spacing: 8))
                            legendLayout {
                                legendChip(label: "Makes the hand", isActive: true)
                                legendChip(label: "Kicker", isActive: false)
                            }
                            .padding(.top, 4)
                        }

                        VStack(spacing: 12) {
                            ForEach(HandRankingGuideItem.all) { item in
                                HandRankingCardRow(item: item)
                            }
                        }
                    }
                    .padding(18)
                    .background(Color(red: 0.914, green: 0.929, blue: 0.871), in: RoundedRectangle(cornerRadius: 22))

                    Text("In Texas Hold’em, make the best five-card hand from your two hole cards and five community cards. You can use both, one, or neither hole card.").font(.subheadline).foregroundStyle(Palette.muted).lineSpacing(4)
                    Text("Play thoughtfully. Set limits before you sit down, and never chase losses.").font(.footnote).foregroundStyle(Palette.muted)
                }.padding(24).frame(maxWidth: 600).frame(maxWidth: .infinity)
            }.background(Palette.canvas).navigationTitle("Playbook").navigationBarTitleDisplayMode(.inline)
        }
    }

    private func legendChip(label: String, isActive: Bool) -> some View {
        HStack(spacing: 6) {
            RoundedRectangle(cornerRadius: 3)
                .fill(isActive ? Color(red: 1.0, green: 0.992, blue: 0.97) : Color(red: 0.953, green: 0.949, blue: 0.918))
                .overlay(
                    RoundedRectangle(cornerRadius: 3)
                        .stroke(isActive ? Palette.gold : Palette.line, lineWidth: isActive ? 1.5 : 1)
                )
                .frame(width: 11, height: 14)
                .opacity(isActive ? 1 : 0.55)
            Text(label)
                .font(.caption2.weight(.medium))
                .foregroundStyle(Palette.ink)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(Color(red: 0.969, green: 0.973, blue: 0.945), in: Capsule())
        .overlay(Capsule().stroke(Palette.line.opacity(0.8), lineWidth: 1))
    }
}
