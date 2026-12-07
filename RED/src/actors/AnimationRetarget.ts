import * as THREE from 'three';

export function alignRetargetedBoneToBindPose(
  clip: THREE.AnimationClip,
  boneName: string,
  bindPose: THREE.Quaternion,
): THREE.AnimationClip {
  const trackName = `${boneName}.quaternion`;
  let corrected = false;
  const tracks = clip.tracks.map((track) => {
    if (track.name !== trackName || !(track instanceof THREE.QuaternionKeyframeTrack)) return track;
    if (track.values.length < 4) {
      throw new Error(`The "${clip.name}" animation has an empty "${trackName}" track.`);
    }

    const firstRotation = new THREE.Quaternion().fromArray(track.values, 0);
    const correction = bindPose.clone().multiply(firstRotation.invert());
    const values = track.values.slice();
    for (let offset = 0; offset < values.length; offset += 4) {
      const rotation = new THREE.Quaternion().fromArray(values, offset);
      correction.clone().multiply(rotation).normalize().toArray(values, offset);
    }
    corrected = true;
    return new THREE.QuaternionKeyframeTrack(
      track.name,
      track.times,
      values,
      track.getInterpolation(),
    );
  });

  return corrected
    ? new THREE.AnimationClip(clip.name, clip.duration, tracks, clip.blendMode)
    : clip;
}
