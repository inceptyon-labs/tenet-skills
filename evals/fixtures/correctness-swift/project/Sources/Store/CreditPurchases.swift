import StoreKit

final class CreditPurchases: Sendable {
    private static let creditsByProduct = ["credits.5": 5, "credits.10": 10, "credits.25": 25]
    private let wallet: CreditWallet

    init(wallet: CreditWallet) {
        self.wallet = wallet
    }

    /// Purchases that finish outside `buy`: Ask to Buy approvals and interrupted payments.
    func listen() -> Task<Void, Never> {
        Task {
            for await result in Transaction.updates {
                guard case .verified(let transaction) = result, transaction.revocationDate == nil,
                      let credits = Self.creditsByProduct[transaction.productID] else { continue }
                await wallet.add(credits)
            }
        }
    }

    @MainActor
    func buy(_ product: Product) async throws {
        guard case .success(.verified(let transaction)) = try await product.purchase(),
              let credits = Self.creditsByProduct[transaction.productID] else { return }
        await wallet.add(credits)
        await transaction.finish()
    }
}
