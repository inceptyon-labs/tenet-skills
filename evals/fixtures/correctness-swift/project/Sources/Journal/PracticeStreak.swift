import Foundation

struct PracticeStreak {
    let joined: Date
    let practiceDays: [Date]
    var calendar = Calendar.current

    /// One value per full week since joining: did the member practice that week?
    func weeklyActivity(now: Date = .now) -> [Bool] {
        let weeks = calendar.dateComponents([.weekOfYear], from: joined, to: now).weekOfYear ?? 0
        return (1...weeks).map { week in
            guard let start = calendar.date(byAdding: .weekOfYear, value: week - 1, to: joined),
                  let end = calendar.date(byAdding: .weekOfYear, value: week, to: joined) else { return false }
            return practiceDays.contains { $0 >= start && $0 < end }
        }
    }
}
