import Foundation
import UserNotifications

struct ClassReminder {
    let bookingID: Booking.ID
    let studioClass: StudioClass

    /// One hour before the class starts.
    var fireDate: Date {
        studioClass.startsAt.addingTimeInterval(-60 * 60)
    }

    func schedule() async throws {
        let center = UNUserNotificationCenter.current()
        guard try await center.requestAuthorization(options: [.alert, .sound]) else { return }
        let interval = fireDate.timeIntervalSinceNow
        guard interval > 0 else { return }
        let content = UNMutableNotificationContent()
        content.title = studioClass.title
        content.body = "Starts in one hour"
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: interval, repeats: false)
        try await center.add(UNNotificationRequest(identifier: bookingID, content: content, trigger: trigger))
    }

    static func remove(bookingID: Booking.ID) {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [bookingID])
    }

    static func removeAll() {
        UNUserNotificationCenter.current().removeAllPendingNotificationRequests()
    }
}
