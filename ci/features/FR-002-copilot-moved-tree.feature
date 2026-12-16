#status: Draft
@FR-002
Feature: FR-002 A Copilot review whose tree moved keeps what it found and warns
  On a workstation that runs several sessions, a review's tree can move for reasons the review has
  no part in, and the before-and-after check cannot tell the engine's write from another process's.
  So a review whose engine run ends without error, and after which its workspace or a directory the
  caller named differs, ends succeeded. It keeps the engine's findings and every value FR-001
  reports, and it carries a warning naming what differs: each path, under the directory it belongs
  to when the caller named that directory, and the git state when that differs. Every form the
  runtime prints the job in carries the warning: the request's own output, and the job's result and
  status, each in text and in machine-readable form. A request that changed nothing carries no
  warning, and an engine run that ends in error still ends the job failed with the engine's message.

  Copilot is FR-001's stand-in in every scenario. It replays the shape of a real run, records how it
  was started, and does only what a scenario tells it to, here including moving the tree while its
  run is in progress. A workspace and a finished review are as FR-001's features describe them.
  Every scenario states the runtime a short bound, so none waits the real one out.

  Rule: A review after which its tree moved keeps what it found and warns

    # sdlc-scenario: A review after which the workspace moved ends succeeded with the engine's findings and a warning naming what moved
    Scenario Outline: A review after which the workspace moved ends succeeded with the engine's findings and a warning naming what moved
      Given a workspace
      And the engine will <move the workspace> during the review
      When a review of the uncommitted changes is requested
      Then the review ends succeeded with the engine's findings and a warning naming <what moved>

      Examples:
        | move the workspace         | what moved                    |
        | change a committed file    | that file                     |
        | write a new untracked file | that file                     |
        | write a file git ignores   | that file                     |
        | make a commit              | the moved branch              |
        | move the second branch     | that branch                   |
        | stage a change             | the staged file and the index |
        | drop the stash entry       | the stash                     |

    # sdlc-scenario: A review after which a directory it was let read moved ends succeeded with the engine's findings and a warning naming the file under that directory
    Scenario Outline: A review after which a directory it was let read moved ends succeeded with the engine's findings and a warning naming the file under that directory
      Given a workspace
      And the caller lets the review read <a directory>
      And the engine will <change it> during the review
      When a review of the uncommitted changes is requested
      Then the review ends succeeded with the engine's findings and a warning naming that file under that directory

      Examples:
        | a directory               | change it                                 |
        | a sibling repository      | write a new file in that directory        |
        | a plain sibling directory | write a new file in that directory        |
        | a plain sibling directory | change a file's content in that directory |

    # sdlc-scenario: A review after which the workspace moved still reports the session, record, model, tier, credits and tokens the engine reported
    Scenario: A review after which the workspace moved still reports the session, record, model, tier, credits and tokens the engine reported
      Given a workspace
      And the engine will write a new untracked file during the review
      When a review naming no model is requested
      Then the result reports the session, record, model, tier, credits and tokens the engine reported

    # sdlc-scenario: Every form the runtime prints a review in carries the warning its moved workspace drew
    Scenario Outline: Every form the runtime prints a review in carries the warning its moved workspace drew
      Given a workspace
      And the engine will stage a change during the review
      When a review of the uncommitted changes is requested
      Then <a form> carries the warning naming the staged file and the index

      Examples:
        | a form                                        |
        | its own output                                |
        | the job's result in its text form             |
        | the job's result in its machine-readable form |
        | the job's status in its text form             |
        | the job's status in its machine-readable form |

  Rule: A follow-up after which its tree moved keeps what it found and warns

    # sdlc-scenario: A follow-up after which the workspace moved ends succeeded with the engine's findings and a warning naming what moved
    Scenario: A follow-up after which the workspace moved ends succeeded with the engine's findings and a warning naming what moved
      Given a finished review
      And the engine will write a new untracked file during the follow-up
      When a follow-up on that review's Copilot session is requested
      Then the follow-up ends succeeded with the engine's findings and a warning naming that file

    # sdlc-scenario: A follow-up after which the workspace moved still reports what its own run spent
    Scenario: A follow-up after which the workspace moved still reports what its own run spent
      Given a finished review whose engine reported its credits and tokens
      And the engine will report the session's running totals for the follow-up
      And the engine will write a new untracked file during the follow-up
      When a follow-up on that review's Copilot session is requested
      Then the follow-up's credits and tokens are what its own run added to the session

    # sdlc-scenario: Every form the runtime prints a follow-up in carries the warning its moved workspace drew
    Scenario Outline: Every form the runtime prints a follow-up in carries the warning its moved workspace drew
      Given a finished review
      And the engine will write a new untracked file during the follow-up
      When a follow-up on that review's Copilot session is requested
      Then <a form> carries the warning naming that file

      Examples:
        | a form                                        |
        | its own output                                |
        | the job's result in its text form             |
        | the job's result in its machine-readable form |
        | the job's status in its text form             |
        | the job's status in its machine-readable form |

  Rule: A request that changed nothing carries no warning

    # sdlc-scenario: A review that changed nothing carries no warning in any form the runtime prints it in
    Scenario Outline: A review that changed nothing carries no warning in any form the runtime prints it in
      Given a workspace
      When a review of the uncommitted changes is requested
      Then the review succeeded with the engine's findings, and <a form> carries no warning

      Examples:
        | a form                                        |
        | its own output                                |
        | the job's result in its text form             |
        | the job's result in its machine-readable form |
        | the job's status in its text form             |
        | the job's status in its machine-readable form |

    # sdlc-scenario: A follow-up that changed nothing carries no warning in any form the runtime prints it in
    Scenario Outline: A follow-up that changed nothing carries no warning in any form the runtime prints it in
      Given a finished review
      When a follow-up on that review's Copilot session is requested
      Then the follow-up succeeded with the engine's findings, and <a form> carries no warning

      Examples:
        | a form                                        |
        | its own output                                |
        | the job's result in its text form             |
        | the job's result in its machine-readable form |
        | the job's status in its text form             |
        | the job's status in its machine-readable form |

  Rule: An engine run that ends in error still ends the job failed, whatever the tree reads

    # sdlc-scenario: A review whose engine refused its run ends failed with the engine's own message, though its workspace moved
    Scenario Outline: A review whose engine refused its run ends failed with the engine's own message, though its workspace moved
      Given a workspace
      And the engine will refuse <what it refuses>
      And the engine will write a new untracked file during the review
      When a review <asking for it> is requested
      Then the review ends failed with the engine's refusal, word for word, though the engine also wrote a file

      Examples:
        | what it refuses         | asking for it                            |
        | an effort on Fusion     | naming an effort and no model            |
        | a cap below its minimum | stating a cap below the engine's minimum |
