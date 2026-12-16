import SwiftUI

@main
struct PokerCopilotApp: App {
    @StateObject private var store = TableStore()
    @StateObject private var trainer = DailyTrainerStore()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                .environmentObject(trainer)
                .tint(Palette.green)
                .preferredColorScheme(.light)
                .onChange(of: scenePhase) { _, phase in
                    if phase == .active { trainer.refresh() }
                }
        }
    }
}
