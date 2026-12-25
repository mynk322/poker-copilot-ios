import SwiftUI
import UIKit

struct WeeklyProgressStrip: View {
    let digest: WeeklyProgressDigest

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label("WEEKLY PROGRESS", systemImage: "sparkle")
                .font(.caption2.weight(.bold)).tracking(1.4).foregroundStyle(Palette.gold)
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 16) {
                    streak.fixedSize(horizontal: true, vertical: false)
                    Spacer(minLength: 0)
                    reviews.fixedSize(horizontal: true, vertical: false)
                }
                VStack(alignment: .leading, spacing: 14) { streak; reviews }
            }
            .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(Palette.green, in: RoundedRectangle(cornerRadius: 22))
        .foregroundStyle(.white)
    }

    private var streak: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("\(digest.studyStreakDays)-day streak").font(.system(.headline, design: .rounded))
            Text("Daily Spot Trainer + Leak Drills").font(.caption)
            Text("\(digest.leakDrillsMastered)/\(digest.leakDrillsTotal) drills mastered")
                .font(.caption2).foregroundStyle(.white.opacity(0.76))
        }.accessibilityElement(children: .combine)
    }

    private var reviews: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("\(digest.handsReviewedThisWeek) reviewed").font(.system(.headline, design: .rounded))
            Text("Hands this week").font(.caption)
        }.accessibilityElement(children: .combine)
    }
}

struct BankrollTrendCard: View {
    let summary: BankrollSummary
    let currencies: [String]
    @Binding var currency: String

    var body: some View {
        PaperPanel {
            VStack(alignment: .leading, spacing: 15) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 6) {
                        Eyebrow(text: "Session P&L")
                        Text("Bankroll trend").font(.system(.title2, design: .serif)).foregroundStyle(Palette.ink)
                    }
                    Spacer(minLength: 4)
                    if currencies.count > 1 {
                        Menu {
                            Picker("Bankroll currency", selection: $currency) {
                                ForEach(currencies, id: \.self) { Text($0).tag($0) }
                            }
                        } label: {
                            Label(summary.currency, systemImage: "chevron.down")
                                .font(.caption.weight(.semibold)).padding(.horizontal, 10).padding(.vertical, 7)
                                .background(Palette.canvas, in: Capsule())
                        }.accessibilityLabel("Bankroll currency: \(summary.currency)")
                    }
                }
                if summary.points.isEmpty {
                    Text("Log a session to start your bankroll curve.")
                        .font(.subheadline).foregroundStyle(Palette.muted)
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    Text(money(summary.totalNet, currency: summary.currency))
                        .font(.system(.largeTitle, design: .rounded, weight: .medium)).monospacedDigit()
                        .foregroundStyle(summary.totalNet < 0 ? Palette.red : Palette.green)
                        .lineLimit(1).minimumScaleFactor(0.5)
                    BankrollCurve(points: summary.points, currency: summary.currency).id(summary.currency)
                }
                Divider()
                Grid(alignment: .topLeading, horizontalSpacing: 12, verticalSpacing: 14) {
                    if let rate = summary.bbPerHour {
                        GridRow {
                            metric("Win rate · BB/hr", formattedBBPerHour(rate), "Timed sessions with a big blind")
                            metric("Sessions logged", summary.sessionCount.formatted())
                        }
                    }
                    GridRow {
                        metric(summary.hourlyRate == nil && summary.bbPerHundred == nil ? "Avg. session P&L" : "Win rate", rate, rateContext)
                        if summary.bbPerHour == nil { metric("Sessions logged", summary.sessionCount.formatted()) }
                    }
                    GridRow {
                        metric("Advice alignment", summary.adviceAlignmentRate.map(percent) ?? "—", alignmentContext)
                        metric("Biggest leak improved", summary.biggestLeakImproved?.action.title ?? "—", leakContext)
                    }
                }
            }
        }
    }

    private var rate: String {
        summary.formattedWinRate() ?? summary.averageNetPerSession.map { money($0, currency: summary.currency) } ?? "—"
    }

    private var rateContext: String {
        if summary.hourlyRate != nil { return "Timed sessions only" }
        if summary.bbPerHundred != nil { return "Sessions with hands played and big blind" }
        return "Log duration or hands played and big blind to see your win rate"
    }

    private var alignmentContext: String {
        guard let change = summary.adviceAlignmentDelta else { return "All saved hands" }
        return "\(change > 0 ? "+" : "")\(percentagePoints(change)) pp · recent vs earlier"
    }

    private var leakContext: String {
        guard let improvement = summary.biggestLeakImproved else { return "No measured improvement yet" }
        return "\(percentagePoints(improvement.differenceRateDrop)) pp fewer action differences"
    }

    private func metric(_ title: String, _ value: String, _ context: String? = nil) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption.weight(.semibold)).foregroundStyle(Palette.muted)
            Text(value).font(.system(.headline, design: .rounded)).foregroundStyle(Palette.ink)
            if let context { Text(context).font(.caption2).foregroundStyle(Palette.muted) }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func percent(_ value: Double) -> String { value.formatted(.percent.precision(.fractionLength(0))) }
    private func percentagePoints(_ value: Double) -> String {
        (value * 100).formatted(.number.precision(.fractionLength(0...1)))
    }
}

private struct BankrollCurve: View {
    let points: [BankrollPoint]
    let currency: String
    @State private var selectedID: UUID?

    private var selected: BankrollPoint? { points.first { $0.id == selectedID } }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            GeometryReader { proxy in
                let plot = Plot(points: points, size: proxy.size)
                Canvas { context, size in
                    let baseline = plot.origin.y
                    var line = Path()
                    line.move(to: plot.origin)
                    for coordinate in plot.coordinates {
                        line.addLine(to: coordinate)
                    }
                    var fill = line
                    fill.addLine(to: CGPoint(x: plot.coordinates.last?.x ?? plot.origin.x, y: baseline))
                    fill.closeSubpath()

                    for positive in [true, false] {
                        let color = positive ? Palette.green : Palette.red
                        let region = positive
                            ? CGRect(x: 0, y: 0, width: size.width, height: baseline)
                            : CGRect(x: 0, y: baseline, width: size.width, height: size.height - baseline)
                        var layer = context
                        layer.clip(to: Path(region))
                        layer.fill(fill, with: .linearGradient(Gradient(colors: [color.opacity(0.24), color.opacity(0.03)]),
                                                               startPoint: CGPoint(x: 0, y: positive ? 0 : size.height),
                                                               endPoint: CGPoint(x: 0, y: baseline)))
                        layer.stroke(line, with: .color(color), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                    }
                    var zero = Path()
                    zero.move(to: CGPoint(x: 19, y: baseline))
                    zero.addLine(to: CGPoint(x: size.width - 5, y: baseline))
                    context.stroke(zero, with: .color(Palette.muted.opacity(0.5)), style: StrokeStyle(lineWidth: 1, dash: [3, 4]))
                    context.draw(Text("0").font(.caption2).foregroundStyle(Palette.muted),
                                 at: CGPoint(x: 6, y: baseline))

                    for (point, location) in zip(points, plot.coordinates) {
                        let isSelected = point.id == selectedID
                        let radius: CGFloat = isSelected ? 5 : 3
                        let dot = Path(ellipseIn: CGRect(x: location.x - radius, y: location.y - radius,
                                                         width: radius * 2, height: radius * 2))
                        context.fill(dot, with: .color(point.cumulativeNet < 0 ? Palette.red : Palette.green))
                        if isSelected { context.stroke(dot, with: .color(Palette.gold), lineWidth: 2) }
                    }
                }
                .contentShape(Rectangle())
                .gesture(SpatialTapGesture().onEnded { tap in
                    guard let index = plot.coordinates.indices.min(by: {
                        abs(plot.coordinates[$0].x - tap.location.x) < abs(plot.coordinates[$1].x - tap.location.x)
                    }) else { return }
                    selectedID = points[index].id
                })
            }
            .frame(height: 126)
            .accessibilityRepresentation {
                BankrollCurveAccessibility(value: accessibilityValue, onAdjust: adjustSelection)
            }
            if let selected {
                VStack(alignment: .leading, spacing: 4) {
                    Text(selected.title).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.ink)
                    Text(selected.date, format: .dateTime.month(.abbreviated).day().year())
                    Text("\(money(selected.sessionNet, currency: currency)) session · \(money(selected.cumulativeNet, currency: currency)) cumulative")
                }.font(.caption).foregroundStyle(Palette.muted)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(10).background(Palette.canvas, in: RoundedRectangle(cornerRadius: 10))
                    .accessibilityElement(children: .combine)
            } else {
                Text("Tap the curve to inspect a session.")
                    .font(.caption).foregroundStyle(Palette.muted)
            }
        }
    }

    private var accessibilityValue: String {
        if let selected { return selected.accessibilityValue(currency: currency) }
        let total = money(points.last?.cumulativeNet ?? 0, currency: currency)
        return "\(total) cumulative, \(points.count) session point\(points.count == 1 ? "" : "s")"
    }

    private func adjustSelection(by step: Int) -> String {
        guard !points.isEmpty else { return accessibilityValue }
        let index = points.firstIndex { $0.id == selectedID } ?? (step > 0 ? -1 : points.count)
        let point = points[min(max(index + step, 0), points.count - 1)]
        selectedID = point.id
        return point.accessibilityValue(currency: currency)
    }

    private struct Plot {
        let coordinates: [CGPoint]
        let origin: CGPoint

        init(points: [BankrollPoint], size: CGSize) {
            let values = points.map { NSDecimalNumber(decimal: $0.cumulativeNet).doubleValue }
            let high = max(0, values.max() ?? 0)
            let low = min(0, values.min() ?? 0)
            let left: CGFloat = 21
            let width = max(0, size.width - left - 8)
            let height = max(0, size.height - 20)
            func y(_ value: Double) -> CGFloat {
                high == low ? size.height / 2 : 10 + height * ((high - value) / (high - low))
            }
            origin = CGPoint(x: left, y: y(0))
            coordinates = values.enumerated().map { index, value in
                CGPoint(x: left + width * CGFloat(index + 1) / CGFloat(values.count), y: y(value))
            }
        }
    }
}

private struct BankrollCurveAccessibility: UIViewRepresentable {
    let value: String
    let onAdjust: (Int) -> String

    func makeUIView(context: Context) -> AdjustableView {
        let view = AdjustableView()
        view.isAccessibilityElement = true
        view.accessibilityLabel = String(localized: "Cumulative session profit and loss")
        view.accessibilityTraits = .adjustable
        return view
    }

    func updateUIView(_ view: AdjustableView, context: Context) {
        view.accessibilityValue = value
        view.onAdjust = onAdjust
    }

    final class AdjustableView: UIView {
        var onAdjust: ((Int) -> String)?

        override func accessibilityIncrement() { accessibilityValue = onAdjust?(1) }
        override func accessibilityDecrement() { accessibilityValue = onAdjust?(-1) }
    }
}

private func money(_ amount: Decimal, currency: String) -> String {
    (amount > 0 ? "+" : "") + amount.formatted(.currency(code: currency))
}
