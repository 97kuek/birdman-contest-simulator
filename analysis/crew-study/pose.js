import * as T from 'three';

export function stand(avatar) {
    avatar.traverse(p=>{if(p.isMesh){p.quaternion.identity();p.scale.setScalar(1);}});
    avatar.getObjectByName('Torso').position.set(0,.908,0);
    for(const [side,s] of [['L',-1],['R',1]]){
      const bone=name=>avatar.getObjectByName(side+'_'+name);
      const arm=bone('ArmUpper'),wrist=bone('ArmEnd'),elbow=bone('ArmLower');
      arm.position.set(.186*s,1.358,0);
      arm.rotation.z=s*.31;
      elbow.position.copy(arm.position).add(new T.Vector3(0,-.315,0).applyQuaternion(arm.quaternion));
      elbow.rotation.set(.03,0,s*.24);
      wrist.position.copy(elbow.position).add(new T.Vector3(0,-.285,0).applyQuaternion(elbow.quaternion));
      wrist.rotation.set(-Math.PI/2,s*1.3,0,'ZYX');
      const thigh=bone('LegUpper'),shin=bone('LegLower'),shoe=bone('LegEnd');
      thigh.position.set(.094*s,.908,0);
      thigh.rotation.z=.078*s;
      shin.position.copy(thigh.position).add(new T.Vector3(0,-.415,0).applyQuaternion(thigh.quaternion));
      shin.rotation.z=.05*s;
      shoe.position.copy(shin.position).add(new T.Vector3(0,-.415,0).applyQuaternion(shin.quaternion));
      shoe.rotation.y=-.1*s;
    }
}
