import Foundation

struct ClassCache {
    private var stored: [StudioClass.ID: StudioClass] = [:]

    mutating func merge(_ fresh: [StudioClass]) {
        stored.merge(fresh.map { ($0.id, $0) }) { current, _ in current }
    }

    func upcoming(after date: Date) -> [StudioClass] {
        stored.values.filter { $0.startsAt > date }.sorted { $0.startsAt < $1.startsAt }
    }
}
