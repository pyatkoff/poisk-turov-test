"""Pin the scheduled-only cold-validation budget; never extend live receipt proof."""
from pathlib import Path
import re
import unittest

WORKFLOW = Path(__file__).resolve().parents[1] / '.github/workflows/collect-anytour-tours.yml'

class ScheduledValidationBudget(unittest.TestCase):
    def test_exact_event_budget(self):
        text = WORKFLOW.read_text()
        job = text.split('\n  validate:\n', 1)[1].split('\n  collect-production:\n', 1)[0]
        expr = re.search(r'^    timeout-minutes: \$\{\{ \((.*)\) && (\d+) \|\| (\d+) \}\}$', job, re.M)
        self.assertIsNotNone(expr)
        events = re.findall(r"github\.event_name == '([a-z_]+)'", expr[1])
        self.assertEqual(set(events), {'pull_request', 'push', 'schedule'})
        self.assertEqual((int(expr[2]), int(expr[3])), (6, 3))
        self.assertIn("if: steps.native_main_validation.outputs.accepted != 'true'", job)
        self.assertIn("php hotel-price-publisher/tools/direct_demand/operations/test-monitor-price-contract.php", job)
        self.assertIn('python3 tests/monitor_price_hook_workflow_test.py', job)
        self.assertIn('&& needs.validate.result == \'success\'', text)

if __name__ == '__main__':
    unittest.main()
