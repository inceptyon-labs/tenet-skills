import Foundation

enum WalletError: Error {
    case notEnoughCredits
}

actor CreditWallet {
    private let defaults: UserDefaults
    private(set) var balance: Int

    init(defaults: sending UserDefaults) {
        self.defaults = defaults
        balance = defaults.integer(forKey: "credits")
    }

    func book(_ studioClass: StudioClass, people: Int, using api: BookingAPI) async throws -> Booking {
        let cost = studioClass.credits * people
        guard balance >= cost else { throw WalletError.notEnoughCredits }
        let booking = try await api.createBooking(classID: studioClass.id, people: people)
        balance -= cost
        defaults.set(balance, forKey: "credits")
        return booking
    }

    func add(_ credits: Int) {
        balance += credits
        defaults.set(balance, forKey: "credits")
    }
}
