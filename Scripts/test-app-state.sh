#!/bin/bash
set -euo pipefail
test_dir=$(mktemp -d)
trap 'rm -rf "$test_dir"' EXIT
swiftc -O -emit-library -emit-module -module-name PokerEngine PokerEngine/Sources/PokerEngine/*.swift -o "$test_dir/libPokerEngine.dylib" -emit-module-path "$test_dir/PokerEngine.swiftmodule"
swiftc -parse-as-library -I "$test_dir" -L "$test_dir" -lPokerEngine PokerCopilot/Models/*.swift Tests/StateRegression.swift -o "$test_dir/state-tests"
DYLD_LIBRARY_PATH="$test_dir" "$test_dir/state-tests"
swiftc -parse-as-library -I "$test_dir" -L "$test_dir" -lPokerEngine PokerCopilot/Models/*.swift Tests/SessionRegression.swift -o "$test_dir/session-tests"
DYLD_LIBRARY_PATH="$test_dir" "$test_dir/session-tests"
swiftc -parse-as-library -I "$test_dir" -L "$test_dir" -lPokerEngine PokerCopilot/Models/*.swift Tests/SavedHandInsightsRegression.swift -o "$test_dir/insights-tests"
DYLD_LIBRARY_PATH="$test_dir" "$test_dir/insights-tests"
swiftc -parse-as-library -I "$test_dir" -L "$test_dir" -lPokerEngine PokerCopilot/Models/*.swift PokerCopilot/Views/Theme.swift PokerCopilot/Views/EngineAdvicePanel.swift Tests/EngineBridgeRegression.swift -o "$test_dir/bridge-tests"
DYLD_LIBRARY_PATH="$test_dir" "$test_dir/bridge-tests"
swiftc -O -parse-as-library -I "$test_dir" -L "$test_dir" -lPokerEngine PokerCopilot/Models/DailyTrainer.swift Tests/TrainerRegression.swift -o "$test_dir/trainer-tests"
DYLD_LIBRARY_PATH="$test_dir" "$test_dir/trainer-tests"
swiftc -O -parse-as-library -I "$test_dir" -L "$test_dir" -lPokerEngine PokerCopilot/Models/*.swift Tests/LeakDrillsRegression.swift -o "$test_dir/leak-drill-tests"
DYLD_LIBRARY_PATH="$test_dir" "$test_dir/leak-drill-tests"
swiftc -parse-as-library -I "$test_dir" -L "$test_dir" -lPokerEngine PokerCopilot/Models/*.swift Tests/HandReplayRegression.swift -o "$test_dir/replay-tests"
DYLD_LIBRARY_PATH="$test_dir" "$test_dir/replay-tests"
swiftc -parse-as-library -I "$test_dir" -L "$test_dir" -lPokerEngine PokerCopilot/Models/*.swift Tests/TablePresetsRegression.swift -o "$test_dir/preset-tests"
DYLD_LIBRARY_PATH="$test_dir" "$test_dir/preset-tests"
swiftc -parse-as-library -I "$test_dir" -L "$test_dir" -lPokerEngine PokerCopilot/Models/*.swift Tests/ChallengePackRegression.swift -o "$test_dir/pack-tests"
DYLD_LIBRARY_PATH="$test_dir" "$test_dir/pack-tests"
