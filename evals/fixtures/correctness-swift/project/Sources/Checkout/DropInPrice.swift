import Foundation

struct DropInPrice {
    let dollars: Double

    var cents: Int {
        Int(dollars * 100)
    }
}
