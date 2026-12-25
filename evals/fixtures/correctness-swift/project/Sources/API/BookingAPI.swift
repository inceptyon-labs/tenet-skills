import Foundation

protocol BookingAPI: Sendable {
    func bookings() async throws -> [Booking]
    func createBooking(classID: String, people: Int) async throws -> Booking
    func cancelBooking(id: String) async throws
    /// Classes that are new or changed since the last call. The studio never removes one.
    func classes() async throws -> [StudioClass]
    /// Teachers who are new or changed since the last call. The studio never removes one.
    func teachers() async throws -> [Teacher]
    /// `pageCount` is 0 when nothing matches.
    func searchClasses(_ text: String, page: Int) async throws -> SearchPage
    func searchTeachers(_ text: String) async throws -> [Teacher]
    /// The server takes one payment per `requestID`, however often it is sent.
    func payDropIn(requestID: UUID, classID: String, amountInCents: Int, tipInCents: Int) async throws
    func signIn(email: String, code: String) async throws -> SessionResponse
}

struct SessionResponse: Decodable, Sendable {
    /// Milliseconds since 1970.
    let expiresAt: Double
}
