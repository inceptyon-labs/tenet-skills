import SwiftUI

struct ClassDetailView: View {
    @Environment(Services.self) private var services
    let studioClass: StudioClass
    @State private var people = 1
    @State private var isBooking = false
    @State private var message: String?

    var body: some View {
        Form {
            Text(studioClass.startsAt.formatted(date: .complete, time: .shortened))
            Section("Every week") {
                ForEach(WeeklySeries(firstClass: studioClass.startsAt, weeks: 8).dates, id: \.self) { date in
                    Text(date.formatted(date: .abbreviated, time: .shortened))
                }
            }
            PeoplePicker(freeSeats: studioClass.freeSeats, people: $people)
            Button("Book for \(studioClass.credits * people) credits") { book() }
                .disabled(isBooking || studioClass.freeSeats == 0)
            NavigationLink("Pay for a drop-in") { CheckoutView(studioClass: studioClass) }
            if let message { Text(message) }
        }
        .navigationTitle(studioClass.title)
    }

    private func book() {
        guard !isBooking else { return }
        isBooking = true
        Task {
            defer { isBooking = false }
            let booking: Booking
            do {
                booking = try await services.wallet.book(studioClass, people: people, using: services.api)
                services.bookings.add(booking)
                message = "You're booked."
            } catch WalletError.notEnoughCredits {
                message = "You don't have enough credits."
                return
            } catch {
                message = "That didn't work. Check your bookings before you try again."
                return
            }
            do {
                if try services.preferences.load().remindersOn {
                    try await ClassReminder(bookingID: booking.id, studioClass: studioClass).schedule()
                }
            } catch {
                message = "You're booked, but the reminder could not be set."
            }
        }
    }
}
