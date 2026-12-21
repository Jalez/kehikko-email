Feature: Opening Email before setting up mail
  @UC-EMAIL-1
  Scenario: Open Email without a project
    When I open Email without a project
    Then I see that no mail accounts are set up

  @UC-EMAIL-2
  Scenario: Read the password notice in a project
    When I open Email in a project
    Then I see that no mail accounts are set up
    And the notice says my Mac will ask before reading a password
