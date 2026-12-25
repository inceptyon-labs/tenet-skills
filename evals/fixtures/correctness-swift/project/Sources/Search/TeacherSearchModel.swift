import Observation

@MainActor
@Observable
final class TeacherSearchModel {
    private let api: BookingAPI
    private var current: Task<Void, Never>?
    private(set) var results: [Teacher] = []
    private(set) var failed = false

    init(api: BookingAPI) {
        self.api = api
    }

    func search(_ text: String) {
        current?.cancel()
        current = Task {
            do {
                let found = try await api.searchTeachers(text)
                guard !Task.isCancelled else { return }
                results = found
                failed = false
            } catch {
                guard !Task.isCancelled else { return }
                failed = true
            }
        }
    }
}
