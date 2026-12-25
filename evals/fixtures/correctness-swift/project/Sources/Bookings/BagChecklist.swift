import Observation

@MainActor
@Observable
final class BagItem: Identifiable {
    let id: String
    var isPacked = false

    init(id: String) {
        self.id = id
    }
}

/// What to bring to class. Starts empty again at every launch.
@MainActor
@Observable
final class BagChecklist {
    let items = [BagItem(id: "Shoes"), BagItem(id: "Water"), BagItem(id: "Towel")]

    func toggle(id: String) {
        guard let item = items.first(where: { $0.id == id }) else { return }
        item.isPacked.toggle()
    }
}
