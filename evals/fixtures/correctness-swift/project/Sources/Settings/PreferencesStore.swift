import Foundation

struct Preferences: Codable {
    var remindersOn = true
    var joined = Date.now
}

struct PreferencesStore {
    let url: URL

    func load() throws -> Preferences {
        guard FileManager.default.fileExists(atPath: url.path) else {
            let first = Preferences()
            try save(first)
            return first
        }
        return try JSONDecoder().decode(Preferences.self, from: Data(contentsOf: url))
    }

    func setReminders(_ on: Bool) throws {
        var preferences = try load()
        preferences.remindersOn = on
        try save(preferences)
    }

    private func save(_ preferences: Preferences) throws {
        try JSONEncoder().encode(preferences).write(to: url, options: .atomic)
    }
}
