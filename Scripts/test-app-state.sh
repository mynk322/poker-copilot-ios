#!/bin/bash
set -euo pipefail
test_dir=$(mktemp -d)
trap 'rm -rf "$test_dir"' EXIT
swiftc -parse-as-library PokerCopilot/Models/TableState.swift Tests/StateRegression.swift -o "$test_dir/state-tests"
"$test_dir/state-tests"
swiftc -O -emit-library -emit-module -module-name PokerEngine PokerEngine/Sources/PokerEngine/*.swift -o "$test_dir/libPokerEngine.dylib" -emit-module-path "$test_dir/PokerEngine.swiftmodule"
swiftc -parse-as-library -I "$test_dir" -L "$test_dir" -lPokerEngine PokerCopilot/Models/TableState.swift PokerCopilot/Views/Theme.swift PokerCopilot/Views/EngineAdvicePanel.swift Tests/EngineBridgeRegression.swift -o "$test_dir/bridge-tests"
DYLD_LIBRARY_PATH="$test_dir" "$test_dir/bridge-tests"
swiftc -O -parse-as-library -I "$test_dir" -L "$test_dir" -lPokerEngine PokerCopilot/Models/DailyTrainer.swift Tests/TrainerRegression.swift -o "$test_dir/trainer-tests"
DYLD_LIBRARY_PATH="$test_dir" "$test_dir/trainer-tests"
