import Observation

@MainActor
@Observable
final class ClassSearchModel {
    private let api: BookingAPI
    private(set) var results: [StudioClass] = []
    private(set) var pageCount = 1
    private(set) var failed = false

    init(api: BookingAPI) {
        self.api = api
    }

    func search(_ text: String, page: Int = 1) {
        Task {
            do {
                let found = try await api.searchClasses(text, page: page)
                results = found.classes
                pageCount = found.pageCount
                failed = false
            } catch {
                failed = true
            }
        }
    }
}
