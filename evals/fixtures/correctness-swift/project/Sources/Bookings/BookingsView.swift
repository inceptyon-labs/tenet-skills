import SwiftUI

struct BookingsView: View {
    @Environment(Services.self) private var services
    let bookings: BookingList
    let checklist: BagChecklist
    @State private var message: String?

    var body: some View {
        List {
            if let message { Text(message) }
            Section("Booked") {
                ForEach(bookings.bookings.filter { $0.status == .confirmed }) { booking in
                    Button("Cancel \(booking.title)") { cancel(booking) }
                }
            }
            Section("In your bag") {
                ForEach(checklist.items) { item in
                    Button(item.isPacked ? "\(item.id): packed" : "\(item.id): not packed") {
                        checklist.toggle(id: item.id)
                    }
                }
            }
        }
        .refreshable {
            do {
                try await bookings.load(using: services.api)
                message = nil
            } catch {
                message = "Your bookings could not be loaded."
            }
        }
    }

    private func cancel(_ booking: Booking) {
        Task {
            do {
                if let cancelled = try await bookings.cancel(id: booking.id, using: services.api) {
                    ClassReminder.remove(bookingID: cancelled.id)
                    message = "\(cancelled.title) is cancelled."
                }
            } catch {
                message = "The booking could not be cancelled."
            }
        }
    }
}
