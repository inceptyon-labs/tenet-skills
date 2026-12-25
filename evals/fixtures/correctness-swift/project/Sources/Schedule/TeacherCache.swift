import Foundation

struct TeacherCache {
    private var stored: [Teacher.ID: Teacher] = [:]

    mutating func merge(_ fresh: [Teacher]) {
        stored.merge(fresh.map { ($0.id, $0) }) { _, latest in latest }
    }

    var sorted: [Teacher] {
        stored.values.sorted { $0.name < $1.name }
    }
}
