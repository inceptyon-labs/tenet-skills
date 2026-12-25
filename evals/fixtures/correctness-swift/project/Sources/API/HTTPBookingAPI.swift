import Foundation

struct HTTPBookingAPI: BookingAPI {
    let baseURL: URL

    private struct ClassDTO: Decodable {
        let id: String
        let title: String
        let startsAt: Double
        let credits: Int
        let freeSeats: Int
        let dropInPrice: Double
        let posterURL: URL

        var model: StudioClass {
            StudioClass(
                id: id,
                title: title,
                startsAt: Date(timeIntervalSince1970: startsAt / 1000),
                credits: credits,
                freeSeats: freeSeats,
                dropInPrice: dropInPrice,
                posterURL: posterURL
            )
        }
    }

    private struct TeacherDTO: Decodable {
        let id: String
        let name: String
        let bio: String
    }

    private struct PageDTO: Decodable {
        let classes: [ClassDTO]
        let pageCount: Int
    }

    private struct Empty: Decodable {}

    func bookings() async throws -> [Booking] {
        try await send("GET", "bookings")
    }

    func createBooking(classID: String, people: Int) async throws -> Booking {
        try await send("POST", "bookings", body: ["classId": classID, "people": String(people)])
    }

    func cancelBooking(id: String) async throws {
        let _: Empty = try await send("DELETE", "bookings/\(id)")
    }

    func classes() async throws -> [StudioClass] {
        let list: [ClassDTO] = try await send("GET", "classes")
        return list.map(\.model)
    }

    func teachers() async throws -> [Teacher] {
        let list: [TeacherDTO] = try await send("GET", "teachers")
        return list.map { Teacher(id: $0.id, name: $0.name, bio: $0.bio) }
    }

    func searchClasses(_ text: String, page: Int) async throws -> SearchPage {
        let result: PageDTO = try await send("GET", "classes/search", query: ["q": text, "page": String(page)])
        return SearchPage(classes: result.classes.map(\.model), pageCount: result.pageCount)
    }

    func searchTeachers(_ text: String) async throws -> [Teacher] {
        let list: [TeacherDTO] = try await send("GET", "teachers/search", query: ["q": text])
        return list.map { Teacher(id: $0.id, name: $0.name, bio: $0.bio) }
    }

    func payDropIn(requestID: UUID, classID: String, amountInCents: Int, tipInCents: Int) async throws {
        let body = [
            "requestId": requestID.uuidString,
            "classId": classID,
            "amount": String(amountInCents),
            "tip": String(tipInCents)
        ]
        let _: Empty = try await send("POST", "drop-ins", body: body)
    }

    func signIn(email: String, code: String) async throws -> SessionResponse {
        try await send("POST", "session", body: ["email": email, "code": code])
    }

    /// Every response has a JSON body, `{}` when there is nothing to return.
    private func send<T: Decodable>(
        _ method: String,
        _ path: String,
        query: [String: String] = [:],
        body: [String: String]? = nil
    ) async throws -> T {
        var url = baseURL.appending(path: path)
        url.append(queryItems: query.map { URLQueryItem(name: $0.key, value: $0.value) })
        var request = URLRequest(url: url)
        request.httpMethod = method
        if let body {
            request.httpBody = try JSONEncoder().encode(body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }
}
