import Foundation

struct WeeklySeries {
    let firstClass: Date
    let weeks: Int

    var dates: [Date] {
        (0..<weeks).map { firstClass.addingTimeInterval(Double($0) * 7 * 24 * 60 * 60) }
    }
}
