import Foundation
import Observation

@MainActor
@Observable
final class ScheduleModel {
    private let api: BookingAPI
    private var classCache = ClassCache()
    private var teacherCache = TeacherCache()
    private(set) var classes: [StudioClass] = []
    private(set) var teachers: [Teacher] = []
    private(set) var failed = false

    init(api: BookingAPI) {
        self.api = api
    }

    func refresh() async {
        do {
            classCache.merge(try await api.classes())
            classes = classCache.upcoming(after: .now)
            teacherCache.merge(try await api.teachers())
            teachers = teacherCache.sorted
            failed = false
        } catch {
            failed = true
        }
    }
}
