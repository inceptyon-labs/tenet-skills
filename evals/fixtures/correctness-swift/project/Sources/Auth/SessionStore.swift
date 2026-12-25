import Foundation
import Observation

@MainActor
@Observable
final class SessionStore {
    private(set) var expiresAt: Date?

    var isSignedIn: Bool {
        guard let expiresAt else { return false }
        return expiresAt > .now
    }

    func signIn(email: String, code: String, using api: BookingAPI) async throws {
        let response = try await api.signIn(email: email, code: code)
        expiresAt = Date(timeIntervalSince1970: response.expiresAt)
    }
}
