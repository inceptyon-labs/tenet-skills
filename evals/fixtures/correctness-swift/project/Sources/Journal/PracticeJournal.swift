import Foundation

struct JournalEntry: Codable, Identifiable {
    enum Mood: String, Codable, CaseIterable { case great, fine, tired }
    let id: UUID
    let date: Date
    let text: String
    let mood: Mood
}

struct PracticeJournal {
    let url: URL

    func entries() throws -> [JournalEntry] {
        try JSONDecoder().decode([JournalEntry].self, from: Data(contentsOf: url))
    }

    func add(_ entry: JournalEntry) throws {
        var all = (try? entries()) ?? []
        all.append(entry)
        try JSONEncoder().encode(all).write(to: url, options: .atomic)
    }
}
