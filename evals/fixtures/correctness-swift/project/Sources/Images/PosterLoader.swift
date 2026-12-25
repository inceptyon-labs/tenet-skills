import Foundation

actor PosterLoader {
    private var loads: [URL: Task<Data, Error>] = [:]

    func data(for url: URL) async throws -> Data {
        if let load = loads[url] { return try await load.value }
        let load = Task {
            let (data, response) = try await URLSession.shared.data(from: url)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
            return data
        }
        loads[url] = load
        do {
            return try await load.value
        } catch {
            loads[url] = nil
            throw error
        }
    }
}
