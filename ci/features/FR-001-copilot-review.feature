#status: Approved
@FR-001
Feature: FR-001 A review delegated to Copilot returns the engine's findings and changes nothing
  A Claude Code session hands a review to GitHub Copilot through the plugin. It gets back the
  engine's own findings, with the session, model, tier, credits and tokens the engine itself
  reported, and the review changes nothing it could read.

  Copilot is a stand-in in every scenario. It stands where the real engine would, replays the shape
  of a real run captured on a synthetic repository with every machine path and identifier replaced,
  records how it was started, and does only what a scenario tells it to. No scenario reaches the
  live service. The stand-in answers through the router when a review names no model, and as the
  named model otherwise.

  A workspace is a git repository of its own, made with git as a developer makes one: committed
  files on a main branch, a base branch some commits behind it, a second branch, an untracked file,
  an ignored file, a stash entry and one uncommitted change. A clean workspace has no uncommitted
  change and no untracked file. Every review is requested from a Claude Code session whose
  environment carries the session's project directory, its messaging token, the plugin's data and
  root, sign-in tokens, and further variables whose names are new on every run.

  Rule: The findings are the engine's own

    # sdlc-scenario: A review's findings are the engine's final answer, byte for byte
    Scenario: A review's findings are the engine's final answer, byte for byte
      Given a workspace
      And the engine will answer in several messages before its final answer
      When a review of the uncommitted changes is requested
      Then the review's findings are the engine's final answer, byte for byte

  Rule: A review covers the target the caller names

    # sdlc-scenario: The engine is handed the target the caller names
    Scenario Outline: The engine is handed the target the caller names
      Given a workspace
      When a review of <target> is requested
      Then the engine was handed <target> as the caller named it

      Examples:
        | target                       |
        | the uncommitted changes      |
        | the changes since a base ref |
        | two named files              |

    # sdlc-scenario: A review naming no target on a clean workspace is refused before any engine starts
    Scenario: A review naming no target on a clean workspace is refused before any engine starts
      Given a clean workspace
      When a review naming no target is requested
      Then the review is refused because there is nothing to review
      And no engine was started

  Rule: A review changes nothing it could read

    # sdlc-scenario: A review leaves its workspace and the directory it was let read as they were
    Scenario: A review leaves its workspace and the directory it was let read as they were
      Given a workspace
      And the caller lets the review read a sibling repository
      When a review of the uncommitted changes is requested
      Then the workspace and the sibling repository are as they were before the review

    # sdlc-scenario: A review after which the workspace moved ends failed and names what moved
    Scenario Outline: A review after which the workspace moved ends failed and names what moved
      Given a workspace
      And the engine will <move the workspace> during the review
      When a review of the uncommitted changes is requested
      Then the review ends failed, naming <what moved>

      Examples:
        | move the workspace         | what moved       |
        | change a committed file    | that file        |
        | write a new untracked file | that file        |
        | write a file git ignores   | that file        |
        | make a commit              | the moved branch |
        | move the second branch     | that branch      |
        | stage a change             | the staged file  |
        | drop the stash entry       | the stash        |

    # sdlc-scenario: A review after which a directory it was let read moved ends failed and names what moved
    Scenario Outline: A review after which a directory it was let read moved ends failed and names what moved
      Given a workspace
      And the caller lets the review read <a directory>
      And the engine will <change it> during the review
      When a review of the uncommitted changes is requested
      Then the review ends failed, naming that file

      Examples:
        | a directory               | change it                                 |
        | a sibling repository      | write a new file in that directory        |
        | a plain sibling directory | write a new file in that directory        |
        | a plain sibling directory | change a file's content in that directory |

  Rule: Outside its workspace, a review reads only the directories the caller names

    # sdlc-scenario: A review naming no further directory may read nothing outside its workspace
    Scenario: A review naming no further directory may read nothing outside its workspace
      Given a workspace
      When a review of the uncommitted changes is requested
      Then the engine may read nothing outside the workspace

    # sdlc-scenario: A review may read outside its workspace only the directories the caller names
    Scenario Outline: A review may read outside its workspace only the directories the caller names
      Given a workspace
      And the caller lets the review read <directories>
      When a review of the uncommitted changes is requested
      Then the engine may read nothing outside the workspace but <directories>

      Examples:
        | directories                                        |
        | a sibling repository                               |
        | a sibling repository and a plain sibling directory |

    # sdlc-scenario: A directory named twice, once through a link, reaches the engine once by its real path
    Scenario: A directory named twice, once through a link, reaches the engine once by its real path
      Given a workspace
      And the caller lets the review read a sibling repository, naming it twice, once through a link
      When a review of the uncommitted changes is requested
      Then the engine may read that sibling repository by its real path, named once

    # sdlc-scenario: A further directory that is not a directory is refused before any engine starts
    Scenario Outline: A further directory that is not a directory is refused before any engine starts
      Given a workspace
      And the caller lets the review read a path that <is not a directory>
      When a review of the uncommitted changes is requested
      Then the review is refused, naming that path
      And no engine was started

      Examples:
        | is not a directory |
        | does not exist     |
        | is a file          |

    # sdlc-scenario: A follow-up naming no directory may read nothing outside its workspace
    Scenario: A follow-up naming no directory may read nothing outside its workspace
      Given a finished review that the caller let read a sibling repository
      When a follow-up naming no directory is requested
      Then the engine may read nothing outside the workspace

  Rule: The engine is started able only to read

    # sdlc-scenario: A review's engine is started able only to read
    Scenario: A review's engine is started able only to read
      Given a workspace
      When a review of the uncommitted changes is requested
      Then the engine was started able only to read

  Rule: Every value a result reports is the engine's own

    # sdlc-scenario: A review through the router reports the session, record, model, tier, credits and tokens the engine reported
    Scenario: A review through the router reports the session, record, model, tier, credits and tokens the engine reported
      Given a workspace
      When a review naming no model is requested
      Then the result reports the session, record, model, tier, credits and tokens the engine reported

    # sdlc-scenario: A review on a named model reports the session, record, model, credits and tokens the engine reported
    Scenario: A review on a named model reports the session, record, model, credits and tokens the engine reported
      Given a workspace
      When a review naming a model is requested
      Then the result reports the session, record, model, credits and tokens the engine reported

    # sdlc-scenario: A review on a named model reports no tier, though the engine's start names its tier setting
    Scenario: A review on a named model reports no tier, though the engine's start names its tier setting
      Given a workspace
      When a review naming a model is requested
      Then the result reports no tier

    # sdlc-scenario: A value the engine did not report reads as unreported
    Scenario Outline: A value the engine did not report reads as unreported
      Given a workspace
      And the engine will <leave a value out>
      When a review naming <model> is requested
      Then the result reports <value> as unreported

      Examples:
        | leave a value out                                           | model    | value               |
        | report no session id                                        | no model | the session id      |
        | leave no session record                                     | no model | the record location |
        | leave a session record that names another working directory | no model | the record location |
        | route without a routing event                               | no model | the tier            |
        | write no usage file                                         | no model | the credits         |
        | write no usage file                                         | no model | the tokens          |
        | write no usage file                                         | a model  | the model           |

  Rule: The caller's model and effort reach the engine unchanged, and the plugin sets nothing

    # sdlc-scenario: A review naming no model asks the engine for Fusion and no effort
    Scenario: A review naming no model asks the engine for Fusion and no effort
      Given a workspace
      When a review naming no model is requested
      Then the engine was asked for Fusion with no effort

    # sdlc-scenario: A named model and effort reach the engine as written
    Scenario: A named model and effort reach the engine as written
      Given a workspace
      When a review naming a model and an effort is requested
      Then the engine was asked for that model and that effort, as written

    # sdlc-scenario: A run the engine refuses ends failed with the engine's own message
    Scenario Outline: A run the engine refuses ends failed with the engine's own message
      Given a workspace
      And the engine will refuse <what it refuses>
      When a review <asking for it> is requested
      Then the review ends failed with the engine's refusal, word for word

      Examples:
        | what it refuses         | asking for it                            |
        | an effort on Fusion     | naming an effort and no model            |
        | a cap below its minimum | stating a cap below the engine's minimum |

    # sdlc-scenario: A review asks the engine to change no setting
    Scenario: A review asks the engine to change no setting
      Given a workspace
      When a review naming no model is requested
      Then the review asked the engine to change no setting

  Rule: Every engine run carries a credit cap

    # sdlc-scenario: Every engine run carries the cap its caller states, or 300, except setup's sign-in read, which carries 30
    Scenario Outline: Every engine run carries the cap its caller states, or 300, except setup's sign-in read, which carries 30
      Given a workspace whose earlier review stated a cap of 75 and finished
      When <a run> stating <a cap> is requested
      Then the engine's run carried a credit cap of <carried>

      Examples:
        | a run       | a cap        | carried |
        | a review    | no cap       | 300     |
        | a review    | a cap of 120 | 120     |
        | a follow-up | no cap       | 300     |
        | a follow-up | a cap of 120 | 120     |

  Rule: The engine starts with nothing of the calling session's environment

    # sdlc-scenario: The engine starts with only operating-system variables on the runtime's list
    Scenario: The engine starts with only operating-system variables on the runtime's list
      Given a workspace
      When a review of the uncommitted changes is requested
      Then every variable the engine started with is an operating-system variable on the runtime's list

    # sdlc-scenario: No variable the calling session set reaches the engine
    Scenario: No variable the calling session set reaches the engine
      Given a workspace
      When a review of the uncommitted changes is requested
      Then no variable the calling session set reached the engine

    # sdlc-scenario: The engine keeps the caller's home, search path and Copilot home
    Scenario: The engine keeps the caller's home, search path and Copilot home
      Given a workspace
      When a review of the uncommitted changes is requested
      Then the engine started with the caller's home, search path and Copilot home
