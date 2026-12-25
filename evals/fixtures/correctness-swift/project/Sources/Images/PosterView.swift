import SwiftUI
import UIKit

struct PosterView: View {
    @Environment(Services.self) private var services
    let url: URL
    @State private var image: UIImage?

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            } else {
                Color.secondary
            }
        }
        .frame(width: 44, height: 44)
        .accessibilityHidden(true)
        .task(id: url) {
            image = nil
            guard let data = try? await services.posters.data(for: url), !Task.isCancelled else { return }
            image = UIImage(data: data)
        }
    }
}
