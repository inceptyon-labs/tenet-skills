# Footlight

iOS app for booking dance classes at local studios.

- Class credits are bought in the App Store and kept on the device. The server does not count them. A
  class costs one or more credits per person, and a balance never goes below zero. Cancelling a booking
  does not return its credits.
- Times in the API are milliseconds since 1970. Prices are decimal dollars. The checkout service takes
  whole cents.
- The server keeps the session in a cookie. The app only needs to know when it ends.
- A weekly series takes place at the same local time every week.
- Version 1.4 added a mood to every practice journal entry.
