# node analysis/tatsumi-check.js 2025_Tatsumi.csv 2025FlightLog.csv --csv | Rscript analysis/plot-tatsumi-check.R
d <- read.csv(file("stdin"))
png("docs/trainer-run.png",width=1490,height=1410,res=150,bg="white")
par(mfrow=c(3,1),mar=c(3.3,4,3.2,1.5),oma=c(.3,0,.3,.4),las=1,mgp=c(1.7,.4,0),
    family=if(Sys.info()[["sysname"]]=="Darwin") "Hiragino Sans" else "sans",
    cex.axis=.83,col.axis="#41596d",fg="#17364b")
blue <- "#123558"
red <- "#bd451c"
green <- "#007768"
panel <- function(title,xlab,lim,ticks,x) {
  plot(0,0,type="n",xlim=range(x),ylim=lim,xaxs="i",yaxs="i",axes=FALSE,xlab=xlab,ylab="")
  abline(h=ticks,v=x,col="#dce5ea")
  axis(1,x,tick=FALSE)
  axis(2,ticks,tick=FALSE)
  title(main=title,adj=0,cex.main=1.06,line=1.1)
}
panel("体重移動の限界を超えるモーメント（N·m）","離台からの時間（秒）",c(-20,33),seq(-20,30,10),seq(.5,3.5,.25))
abline(h=0,col="#6f879c")
lines(d$t,d$unmet,lwd=2.7,col=red)
value <- d$unmet[match(1.75,d$t)]
points(1.75,value,pch=16,col=red)
text(1.75,28,sprintf("1.75秒　%+.1f",value),col=red)
text(2.12,-10,"0 は可動範囲内。上側は機首上げ、下側は機首下げが不足",col=blue,adj=0,cex=.82)
panel("助走中の対気速度（m/s）","台端通過を基準にした時間（秒）",c(0,9),seq(0,8,2),seq(-3.5,0,.5))
lines(d$time-3.9,d$day,col=red,lwd=2.7)
lines(d$time-3.9,d$calm,col="#8493a4",lwd=2.3,lty=2)
lines(d$time-3.9,d$head,col=green,lwd=2.6)
lines(d$time-3.9,d$pitot,col=blue,lwd=1.3)
points(d$time-3.9,d$pitot,col=blue,pch=16,cex=.59)
legend("topleft",inset=c(.01,.012),legend=c("竜海の実測","昼・初級","無風","向かい風 1.2 m/s"),
       col=c(blue,red,"#8493a4",green),lty=c(1,1,2,1),lwd=2.6,horiz=FALSE,bty="n",cex=.77,xpd=NA)
panel("走りながら機体に伝える力（N）　昼・初級","走り出しからの時間（秒）",c(0,300),seq(0,300,50),seq(0,2.75,.25))
lines(d$elapsed,d$pilot,col=blue,lwd=2.7)
lines(d$elapsed,d$rear,col=red,lwd=2.7)
lines(d$elapsed,d$wing,col=green,lwd=2.7)
legend("topright",legend=c("乗員の足","胴体係","翼持ち１人"),col=c(blue,red,green),lty=1,lwd=2.6,bty="n",cex=.83)
dev.off()
