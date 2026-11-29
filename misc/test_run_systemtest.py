import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import run_systemtest as runner


class FindSdkmanGraalvmTest(unittest.TestCase):

    def setUp(self):
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.candidates = Path(self.temporary_directory.name)

    def tearDown(self):
        self.temporary_directory.cleanup()

    def _java(self, name: str, native_image: bool = True) -> Path:
        home = self.candidates / name
        (home / "bin").mkdir(parents=True)
        if native_image:
            (home / "bin" / "native-image").touch()
        return home

    def test_should_pick_newest_graalvm_with_native_image(self):
        self._java("21.0.2-graalce")
        newest = self._java("25.2.4-graalce")
        self._java("25.10.0-graalce", native_image=False)
        self._java("26.0.1-zulu")

        self.assertEqual(newest, runner.find_sdkman_graalvm(self.candidates))

    def test_should_compare_versions_numerically(self):
        self._java("25.2.4-graalce")
        newest = self._java("25.10.1-graal")

        self.assertEqual(newest, runner.find_sdkman_graalvm(self.candidates))

    def test_should_return_none_without_graalvm(self):
        self._java("25.0.5-zulu")

        self.assertIsNone(runner.find_sdkman_graalvm(self.candidates))
        self.assertIsNone(runner.find_sdkman_graalvm(self.candidates / "missing"))

    def test_should_prefer_graalvm_home_variable(self):
        configured = self._java("21.0.2-graalce")
        with patch.dict("os.environ", {"GRAALVM_HOME": str(configured)}), \
                patch.object(runner, "find_sdkman_graalvm") as find:
            environment = runner.get_graalvm_environment()

        find.assert_not_called()
        self.assertEqual(str(configured), environment["JAVA_HOME"])

    def test_should_fall_back_to_sdkman_graalvm(self):
        found = self._java("25.2.4-graalce")
        with patch.dict("os.environ", {}, clear=False) as environ, \
                patch.object(runner, "find_sdkman_graalvm", return_value=found):
            environ.pop("GRAALVM_HOME", None)
            environment = runner.get_graalvm_environment()

        self.assertEqual(str(found), environment["JAVA_HOME"])
        self.assertEqual(str(found), environment["GRAALVM_HOME"])
        self.assertTrue(environment["PATH"].startswith(str(found / "bin")))


if __name__ == "__main__":
    unittest.main()
