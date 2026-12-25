import SwiftUI

struct ScheduleView: View {
    let model: ScheduleModel

    var body: some View {
        NavigationStack {
            List {
                if model.failed {
                    Text("The schedule could not be loaded.")
                }
                ForEach(model.classes) { studioClass in
                    NavigationLink {
                        ClassDetailView(studioClass: studioClass)
                    } label: {
                        HStack {
                            PosterView(url: studioClass.posterURL)
                            Text(studioClass.title)
                        }
                    }
                }
                Section("Teachers") {
                    ForEach(model.teachers) { teacher in
                        VStack(alignment: .leading) {
                            Text(teacher.name)
                            Text(teacher.bio).font(.caption)
                        }
                    }
                }
            }
            .refreshable { await model.refresh() }
        }
    }
}
