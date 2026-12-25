import SwiftUI

struct SearchView: View {
    @State private var classes: ClassSearchModel
    @State private var teachers: TeacherSearchModel
    @State private var text = ""

    init(api: BookingAPI) {
        _classes = State(initialValue: ClassSearchModel(api: api))
        _teachers = State(initialValue: TeacherSearchModel(api: api))
    }

    var body: some View {
        NavigationStack {
            List {
                if classes.failed || teachers.failed {
                    Text("Search is not available right now.")
                }
                Section("Classes") {
                    ForEach(classes.results) { Text($0.title) }
                    PageStrip(pageCount: classes.pageCount) { classes.search(text, page: $0) }
                }
                Section("Teachers") {
                    ForEach(teachers.results) { Text($0.name) }
                }
            }
            .searchable(text: $text)
            .onChange(of: text) {
                classes.search(text)
                teachers.search(text)
            }
        }
    }
}
