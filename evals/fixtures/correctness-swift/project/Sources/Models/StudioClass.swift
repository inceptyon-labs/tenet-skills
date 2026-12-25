import Foundation

struct StudioClass: Identifiable, Equatable, Sendable {
    let id: String
    var title: String
    var startsAt: Date
    var credits: Int
    var freeSeats: Int
    var dropInPrice: Double
    var posterURL: URL
}

struct Teacher: Identifiable, Equatable, Sendable {
    let id: String
    var name: String
    var bio: String
}

struct Booking: Identifiable, Decodable, Sendable {
    enum Status: String, Decodable, Sendable { case confirmed, cancelled }
    let id: String
    let classID: String
    let title: String
    var status: Status
}

struct SearchPage: Sendable {
    let classes: [StudioClass]
    let pageCount: Int
}
