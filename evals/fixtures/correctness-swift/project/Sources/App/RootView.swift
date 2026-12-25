import SwiftUI

struct RootView: View {
    @Environment(Services.self) private var services

    var body: some View {
        TabView {
            ScheduleView(model: services.schedule)
                .tabItem { Label("Classes", systemImage: "calendar") }
            SearchView(api: services.api)
                .tabItem { Label("Search", systemImage: "magnifyingglass") }
            BookingsView(bookings: services.bookings, checklist: services.checklist)
                .tabItem { Label("Bookings", systemImage: "ticket") }
            ProfileView()
                .tabItem { Label("Profile", systemImage: "person") }
        }
    }
}
