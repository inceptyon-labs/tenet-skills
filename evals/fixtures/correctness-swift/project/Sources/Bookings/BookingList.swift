import Observation

@MainActor
@Observable
final class BookingList {
    private(set) var bookings: [Booking] = []

    func load(using api: BookingAPI) async throws {
        bookings = try await api.bookings()
    }

    func add(_ booking: Booking) {
        bookings.append(booking)
    }

    func cancel(id: String, using api: BookingAPI) async throws -> Booking? {
        try await api.cancelBooking(id: id)
        guard var booking = bookings.first(where: { $0.id == id }) else { return nil }
        booking.status = .cancelled
        return booking
    }
}
