// 카메라 유니폼. 다른 셰이더 앞에 붙인다.
precision highp float;
precision highp int;
uniform vec3 uCameraPosition, uCameraRight, uCameraUp, uCameraForward;
uniform vec2 uTanHalfFov, uLensOffset, uJitter, uResolution;
uniform float uFocusDistance;
