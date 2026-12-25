import CoreLocation
import Foundation

struct Pitch: Decodable {
    let name: String
    let distanceMeters: Double
}

struct PitchFinder {
    private let endpoint = URL(string: "https://club.example.org/pitches/nearest")!

    func nearest(to location: CLLocation) async throws -> Pitch {
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.httpBody = try JSONEncoder().encode([
            "latitude": location.coordinate.latitude,
            "longitude": location.coordinate.longitude,
        ])
        let (data, _) = try await URLSession.shared.data(for: request)
        return try JSONDecoder().decode(Pitch.self, from: data)
    }
}
