import SwiftUI

@main
struct PokerCopilotApp: App {
    @StateObject private var store = TableStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                .tint(Palette.green)
                .preferredColorScheme(.light)
        }
    }
}
