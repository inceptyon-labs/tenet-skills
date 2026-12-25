import SwiftUI

struct CheckoutView: View {
    @Environment(Services.self) private var services
    let studioClass: StudioClass
    @State private var requestID = UUID()
    @State private var tipPercent = 0
    @State private var isPaying = false
    @State private var message: String?

    var body: some View {
        let amount = DropInPrice(dollars: studioClass.dropInPrice).cents
        let tip = Tip(percent: tipPercent).cents(on: amount)
        Form {
            Picker("Tip", selection: $tipPercent) {
                ForEach([0, 10, 15, 20], id: \.self) { Text("\($0)%").tag($0) }
            }
            Button("Pay") { pay(amount: amount, tip: tip) }
                .disabled(isPaying)
            if let message { Text(message) }
        }
    }

    private func pay(amount: Int, tip: Int) {
        guard !isPaying else { return }
        isPaying = true
        Task {
            do {
                try await services.api.payDropIn(
                    requestID: requestID,
                    classID: studioClass.id,
                    amountInCents: amount,
                    tipInCents: tip
                )
                message = "Paid."
            } catch {
                message = "The payment did not go through."
                isPaying = false
            }
        }
    }
}
