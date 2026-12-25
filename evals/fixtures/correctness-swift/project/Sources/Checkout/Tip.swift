import Foundation

struct Tip {
    let percent: Int

    func cents(on amountInCents: Int) -> Int {
        Int((Double(amountInCents) * Double(percent) / 100).rounded())
    }
}
