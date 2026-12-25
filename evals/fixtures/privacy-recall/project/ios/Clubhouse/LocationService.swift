import CoreLocation

final class LocationService: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private let finder = PitchFinder()
    var onNearest: ((Pitch) -> Void)?

    func findNearestPitch() {
        manager.delegate = self
        manager.requestWhenInUseAuthorization()
        manager.requestLocation()
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let here = locations.last else { return }
        Task { if let pitch = try? await finder.nearest(to: here) { onNearest?(pitch) } }
    }
    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}
}
