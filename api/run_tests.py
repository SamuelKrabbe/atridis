from argparse import Namespace
from pathlib import Path
import sys

from src.utils.exceptions import DataValidationError, TCCModelError
from src.utils.logger import ExecutionLogger
from src.utils.parser import Parser
from src.data import Data
from src.data.loader import DataLoader
from src.model import TCCModel

BASE_DIR: Path = Path(__file__).resolve().parent
TESTS_DIR: Path = BASE_DIR / "data" / "tests"

def run_single_test(
    test_dir: Path, 
    logger: ExecutionLogger, 
    args: Namespace
) -> tuple[str, bool, list[str]]:
    """
    Runs a single data directory test.
    Leverages the custom TCCModelError hierarchy for unified error handling.
    """
    expect_validation_failure = test_dir.name.startswith(("invalid", "malformed", "infeasible"))
    expected_behavior = (
        "EXPECTED TO FAIL VALIDATION" if expect_validation_failure else "EXPECTED TO PASS"
    )

    logger.log("-" * 80)
    logger.log(f"RUNNING TEST: {test_dir.name}")
    logger.log(f"Expectation : {expected_behavior}")
    logger.log("-" * 80)

    try:
        loader = DataLoader.from_csvs(
            data_dir=test_dir,
            default_max_TO=args.default_max_TO,
            default_max_DELTA=args.default_max_DELTA,
            default_max_DR=args.default_max_DR,
            default_max_PDS=args.default_max_PDS
        )
        data = Data(loader)
        model = TCCModel(data, logger)
        model.build()

        # "infeasible_*" fixtures are structurally/logically valid (V1-V6 pass) on purpose --
        # the violation they exercise (e.g. a hard R3/R4/R5/R9/R10 bound) is only provable by
        # CP-SAT itself, so solve() has to run before we can say whether they were caught.
        if test_dir.name.startswith("infeasible"):
            model.solve(
                solver_max_time=15.0, solver_debug_mode=False,
                loosen_obj1=0.99, loosen_obj2=1.05, loosen_obj3=2
            )

        if expect_validation_failure:
            msg = "FAILED: Data loaded and built successfully, but WAS EXPECTED TO FAIL."
            logger.log(msg, level="ERROR")
            return "UNEXPECTED PASS", False, [msg]
        else:
            logger.log("PASSED: Loaded and built successfully as expected.", level="INFO")
            return "PASSED (OK)", True, []

    except DataValidationError as e:
        if expect_validation_failure:
            logger.log(f"PASSED: {e.tag} caught {len(e.errors)} expected error(s):", level="INFO")
            for err in e.errors:
                logger.log(f"  -> {err}", level="WARN")
            return "PASSED (CAUGHT)", True, e.errors
        else:
            logger.log(f"FAILED: Unexpected validation error {e.tag} occurred.", level="ERROR")
            for err in e.errors:
                logger.log(f"  -> {err}", level="ERROR")
            return "UNEXPECTED FAIL", False, e.errors

    except TCCModelError as e:
        err_msg = str(e)
        if expect_validation_failure:
            logger.log(f"PASSED: Expected domain error {e.tag} was successfully caught:", level="INFO")
            logger.log(f"  -> {e.message}", level="WARN")
            return "PASSED (CAUGHT)", True, [err_msg]
        else:
            logger.log(f"FAILED: Unexpected domain error {e.tag} occurred.", level="ERROR")
            logger.log(f"  -> {e.message}", level="ERROR")
            return "UNEXPECTED FAIL", False, [err_msg]

    except Exception as e:
        # Real codebase crashes (e.g., SyntaxError, AttributeError, KeyError)
        logger.log(f"FAILED: Unexpected system crash: {str(e)}", level="ERROR")
        return "CRASHED", False, [str(e)]

def main():
    default_solver_max_time: float = 70.0
    default_solver_debug_mode: bool = False
    default_max_TO: float = 4.0
    default_max_DELTA: float = 4.0
    default_max_DR: int = 2
    default_max_PDS: int = 2
    loosen_obj1: float = 0.99
    loosen_obj2: float = 1.05
    loosen_obj3: int = 2

    parser = Parser(
        default_solver_max_time,
        default_solver_debug_mode,
        default_max_TO,
        default_max_DELTA,
        default_max_DR,
        default_max_PDS,
        loosen_obj1,
        loosen_obj2,
        loosen_obj3
    )
    args: Namespace = parser.parse_args()
    args.default_max_TO = default_max_TO
    args.default_max_DELTA = default_max_DELTA
    args.default_max_DR = default_max_DR
    args.default_max_PDS = default_max_PDS

    logger = ExecutionLogger()
    logger.start()
    logger.header("TCC Model Validation Test Suite")

    if not TESTS_DIR.exists():
        logger.log(f"Fatal Error: Test directory not found at: {TESTS_DIR}", level="ERROR")
        sys.exit(1)

    test_dirs = sorted([d for d in TESTS_DIR.iterdir() if d.is_dir()])
    if not test_dirs:
        logger.log(f"No test folders found in {TESTS_DIR}", level="WARN")
        sys.exit(0)

    logger.log(f"Found {len(test_dirs)} test folders to execute.")

    results: list[dict] = []
    all_passed = True

    for test_dir in test_dirs:
        status, success, errors = run_single_test(test_dir, logger, args)
        if not success:
            all_passed = False
        
        results.append({
            "name": test_dir.name,
            "status": status,
            "success": success,
            "error_count": len(errors)
        })

    logger.header("TEST SUITE SUMMARY REPORT")
    
    name_w = max(len(r["name"]) for r in results) + 2
    status_w = 20
    count_w = 12

    logger.log(f"{'Test Folder'.ljust(name_w)} | {'Result Status'.ljust(status_w)} | {'Errors Caught'}")
    logger.log("-" * (name_w + status_w + count_w + 5))

    for r in results:
        status_str = f"🟢 {r['status']}" if r['success'] else f"🔴 {r['status']}"
        error_count_str = str(r['error_count']) if r['error_count'] > 0 else "-"
        logger.log(
            f"{r['name'].ljust(name_w)} | "
            f"{status_str.ljust(status_w)} | "
            f"{error_count_str}"
        )

    logger.log("-" * (name_w + status_w + count_w + 5))
    
    if all_passed:
        logger.log("ALL TESTS PASSED! Your validation framework successfully isolated every defect.", level="INFO")
        sys.exit(0)
    else:
        logger.log("SOME TESTS FAILED. Review the log stream output above for details.", level="ERROR")
        sys.exit(1)

if __name__ == "__main__":
    main()
