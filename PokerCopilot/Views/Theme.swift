import SwiftUI

enum Palette {
    static let canvas = Color(red: 0.97, green: 0.96, blue: 0.93)
    static let green = Color(red: 0.08, green: 0.28, blue: 0.23)
    static let felt = Color(red: 0.12, green: 0.36, blue: 0.29)
    static let ink = Color(red: 0.12, green: 0.17, blue: 0.15)
    static let muted = Color(red: 0.41, green: 0.44, blue: 0.41)
    static let line = Color(red: 0.87, green: 0.88, blue: 0.84)
    static let gold = Color(red: 0.81, green: 0.68, blue: 0.42)
    static let red = Color(red: 0.69, green: 0.24, blue: 0.23)
}

struct Eyebrow: View {
    let text: String
    var body: some View { Text(text.uppercased()).font(.system(size: 10, weight: .bold, design: .rounded)).tracking(1.7).foregroundStyle(Palette.muted) }
}

struct PlayingCardView: View {
    let card: PlayingCard?
    var width: CGFloat = 48
    var highlighted = false
    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 9).fill(card == nil ? Color.white.opacity(0.08) : Color.white)
            RoundedRectangle(cornerRadius: 9).strokeBorder(card == nil ? Color.white.opacity(0.35) : Palette.line.opacity(0.6), style: StrokeStyle(lineWidth: 1, dash: card == nil ? [3, 3] : []))
            if let card {
                VStack(spacing: 0) {
                    HStack { Text(card.rank == "T" ? "10" : card.rank).font(.system(size: width * 0.32, weight: .semibold, design: .serif)); Spacer(minLength: 0) }
                    Spacer(minLength: 1)
                    Text(card.symbol).font(.system(size: width * 0.46))
                }
                .padding(width * 0.13)
                .foregroundStyle(card.isRed ? Palette.red : Palette.green)
            } else {
                Image(systemName: "plus").font(.system(size: width * 0.27, weight: .light)).foregroundStyle(Color.white.opacity(0.65))
            }
        }
        .frame(width: width, height: width * 1.4)
        .shadow(color: .black.opacity(card == nil ? 0 : 0.08), radius: 4, y: 3)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(card?.spoken ?? "Empty card")
    }
}

struct PaperPanel<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        content.padding(18).background(.white, in: RoundedRectangle(cornerRadius: 22))
            .overlay(RoundedRectangle(cornerRadius: 22).stroke(Palette.line.opacity(0.6), lineWidth: 1))
    }
}

struct PrimaryButton: View {
    let title: String
    var icon: String = "arrow.right"
    var action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack { Text(title); Spacer(); Image(systemName: icon) }.font(.system(size: 15, weight: .semibold)).padding(18).foregroundStyle(.white).background(Palette.green, in: RoundedRectangle(cornerRadius: 15))
        }.buttonStyle(.plain)
    }
}
