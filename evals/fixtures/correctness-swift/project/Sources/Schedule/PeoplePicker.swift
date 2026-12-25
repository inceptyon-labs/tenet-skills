import SwiftUI

struct PeoplePicker: View {
    let freeSeats: Int
    @Binding var people: Int

    var body: some View {
        if freeSeats > 0 {
            Picker("People", selection: $people) {
                ForEach(1...freeSeats, id: \.self) { Text("\($0)").tag($0) }
            }
        } else {
            Text("This class is full.")
        }
    }
}
