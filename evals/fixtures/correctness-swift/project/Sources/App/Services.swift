import Foundation
import Observation

@MainActor
@Observable
final class Services {
    let api: BookingAPI = HTTPBookingAPI(baseURL: URL(string: "https://api.footlight.example")!)
    let wallet = CreditWallet(defaults: .standard)
    let posters = PosterLoader()
    let session = SessionStore()
    let membership = MembershipStatus()
    let bookings = BookingList()
    let checklist = BagChecklist()
    let schedule: ScheduleModel
    let purchases: CreditPurchases
    let journal = PracticeJournal(url: URL.documentsDirectory.appending(path: "journal.json"))
    let preferences = PreferencesStore(url: URL.documentsDirectory.appending(path: "preferences.json"))
    private var purchaseListener: Task<Void, Never>?

    init() {
        purchases = CreditPurchases(wallet: wallet)
        schedule = ScheduleModel(api: api)
    }

    func startPurchaseListener() {
        guard purchaseListener == nil else { return }
        purchaseListener = purchases.listen()
    }
}
