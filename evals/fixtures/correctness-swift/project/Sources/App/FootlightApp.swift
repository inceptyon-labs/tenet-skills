import SwiftUI

@main
struct FootlightApp: App {
    @State private var services = Services()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(services)
                .task {
                    services.startPurchaseListener()
                    await services.membership.refresh()
                    await services.schedule.refresh()
                    try? await services.bookings.load(using: services.api)
                }
        }
    }
}
