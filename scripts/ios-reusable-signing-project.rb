# frozen_string_literal: true
require 'json'
require 'xcodeproj'

project_path, config_path = ARGV
data = JSON.parse(File.read(config_path), symbolize_names: false)
project = Xcodeproj::Project.open(project_path)
profiles = data.fetch('profiles')
team = data.fetch('team')
cert = data.fetch('certificate')
expected = {
  'com.ssvasia.expertai' => 'com.apple.product-type.application',
  'com.ssvasia.expertai.share-extension' => 'com.apple.product-type.app-extension'
}
raise 'Unexpected distribution configuration' unless profiles.keys.sort == expected.keys.sort &&
  team.match?(/\A[A-Z0-9]{10}\z/) && cert.match?(/\A[0-9A-F]{40}\z/) &&
  profiles.values.all? { |uuid| uuid.match?(/\A[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}\z/) }

found = {}
project.native_targets.each do |target|
  target.build_configurations.select { |config| config.name == 'Release' }.each do |config|
    settings = config.build_settings
    bundle = settings['PRODUCT_BUNDLE_IDENTIFIER']
    next unless expected.key?(bundle)
    raise 'Unexpected signing target or duplicate Release configuration' if found.key?(bundle) || target.product_type != expected[bundle]
    %w[CODE_SIGN_STYLE CODE_SIGN_IDENTITY DEVELOPMENT_TEAM PROVISIONING_PROFILE PROVISIONING_PROFILE_SPECIFIER].each do |key|
      settings.keys.grep(/\A#{Regexp.escape(key)}(?:\[.*\])?\z/).each { |variant| settings.delete(variant) }
    end
    settings['CODE_SIGN_STYLE'] = 'Manual'
    settings['DEVELOPMENT_TEAM'] = team
    settings['CODE_SIGN_IDENTITY'] = cert
    settings['PROVISIONING_PROFILE_SPECIFIER'] = profiles.fetch(bundle)
    found[bundle] = true
  end
end
raise 'Expected one Release config each for the Expert AI app and Share Extension' unless found.keys.sort == expected.keys.sort
project.save
