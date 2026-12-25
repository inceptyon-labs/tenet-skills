import StoreKit
import SwiftUI

struct ProfileView: View {
    @Environment(Services.self) private var services
    @State private var credits = 0
    @State private var products: [Product] = []
    @State private var activity: [Bool] = []
    @State private var journalText = ""
    @State private var mood = JournalEntry.Mood.fine
    @State private var email = ""
    @State private var code = ""
    @State private var message: String?

    var body: some View {
        Form {
            if !services.session.isSignedIn {
                Section("Sign in") {
                    TextField("Email", text: $email)
                    TextField("Code", text: $code)
                    Button("Sign in") {
                        run {
                            try await services.session.signIn(email: email, code: code, using: services.api)
                            try await services.bookings.load(using: services.api)
                        }
                    }
                }
            }
            Section("Credits: \(credits)") {
                if services.membership.isMember { Text("Yearly member") }
                ForEach(products) { product in
                    Button(product.displayName) { run { try await services.purchases.buy(product) } }
                }
            }
            Section("Practice journal") {
                HStack {
                    ForEach(Array(activity.enumerated()), id: \.offset) { _, practiced in
                        Image(systemName: practiced ? "circle.fill" : "circle")
                    }
                }
                TextField("What did you practice?", text: $journalText)
                Picker("Mood", selection: $mood) {
                    ForEach(JournalEntry.Mood.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                }
                Button("Save") {
                    run {
                        try services.journal.add(JournalEntry(id: UUID(), date: .now, text: journalText, mood: mood))
                        journalText = ""
                    }
                }
            }
            Section("Reminders") {
                Button("Turn off") {
                    run {
                        try services.preferences.setReminders(false)
                        ClassReminder.removeAll()
                    }
                }
                Button("Turn on for new bookings") { run { try services.preferences.setReminders(true) } }
            }
            if let message { Text(message) }
        }
        .task {
            run { products = try await Product.products(for: ["credits.5", "credits.10", "credits.25"]) }
        }
    }

    private func run(_ action: @escaping () async throws -> Void) {
        Task {
            do {
                try await action()
                message = nil
            } catch {
                message = "Something went wrong. Please try again."
            }
            await reload()
        }
    }

    private func reload() async {
        credits = await services.wallet.balance
        guard let preferences = try? services.preferences.load(),
              let entries = try? services.journal.entries() else { return }
        activity = PracticeStreak(joined: preferences.joined, practiceDays: entries.map(\.date)).weeklyActivity()
    }
}
