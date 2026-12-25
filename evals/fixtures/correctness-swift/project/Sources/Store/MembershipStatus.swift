import Observation
import StoreKit

@MainActor
@Observable
final class MembershipStatus {
    private(set) var isMember = false

    func refresh() async {
        var active = false
        for await result in Transaction.currentEntitlements {
            guard case .verified(let transaction) = result else { continue }
            if transaction.productID == "membership.yearly", transaction.revocationDate == nil {
                active = true
            }
        }
        isMember = active
    }
}
