import SwiftUI

struct PageStrip: View {
    let pageCount: Int
    let select: (Int) -> Void

    var body: some View {
        HStack {
            ForEach(1...pageCount, id: \.self) { page in
                Button("\(page)") { select(page) }
            }
        }
    }
}
