# node analysis/tatsumi-reconstruct.js 2025_Tatsumi.csv 2025FlightLog.csv --csv | Rscript analysis/plot-tatsumi-inverse.R
d <- read.csv(file("stdin"))
d <- subset(d,t<=15)
png("docs/tatsumi-inverse.png",width=1470,height=1070,res=145,bg="white")
layout(matrix(c(1,1,2,2,3,4),3,2,byrow=TRUE),heights=c(1.25,1,1))
par(mar=c(2,3.7,3,1),oma=c(1.3,0,0.5,0.5),las=1,mgp=c(1,.45,0),
    family=if(Sys.info()[["sysname"]]=="Darwin") "Hiragino Sans" else "sans",
    cex.axis=.88,col.axis="#41596d",fg="#17364b")
navy <- "#102d48"
red <- "#c44424"
green <- "#007970"
other <- "#75629a"
panel <- function(label,ticks,lim,at=seq(0,15,1)) {
  plot(0,0,type="n",xlim=c(0,15),ylim=lim,xaxs="i",yaxs="i",axes=FALSE,xlab="",ylab="")
  abline(h=ticks,v=at,col="#dce5ea")
  if(min(lim)<0) abline(h=0,col="#91a6b5")
  axis(1,at,tick=FALSE)
  axis(2,ticks,tick=FALSE)
  title(main=label,adj=0,cex.main=1.05,line=.75)
}
key <- function(labels,col,ltys) {
  par(xpd=NA)
  legend("topright",inset=c(0,-.235),legend=labels,col=col,lty=ltys,lwd=2.8,horiz=TRUE,bty="n",cex=.83)
  par(xpd=FALSE)
}
panel("体重移動の推定値   (cm)     ＋後方  /  −前方",seq(-15,15,5),c(-16,17))
rect(0,-10,15,10,col="#1462590b",border=NA)
abline(h=c(-10,10),lty=3,col="#6a827e")
lines(d$t,d$shift/10,lwd=2.4,col=red)
points(d$t,d$air/10,cex=.53,pch=1,col=red)
lines(d$t,d$stock_shift/10,lwd=3,col=green,lty=5)
key(c("ピッチ履歴から推定（上限 ±10 cm）","加速度とモーメントから推定"),c(green,red),c(5,1))
panel("竜海のピッチ角   (°)",seq(-10,5,5),c(-14,6))
show <- function(name,local=FALSE) {
  draw <- function(id,col,lty,w) lines(d$t,d[[paste0(id,"_",name)]],col=col,lwd=w,lty=lty)
  draw("pull",other,1,2.2)
  if(local) draw("local",red,1,2.2)
  draw("log",navy,1,3.8)
  draw("manual",green,5,2.7)
}
show("pitch",TRUE)
key(c("大会実測","引き起こしのみ","ピッチから復元","加速度から復元"),c(navy,other,green,red),c(1,1,5,1))
panel("対気速度   (m/s)",8:12,c(7.5,12.4),seq(0,15,3))
show("speed")
panel("高度計の指示   (m)",seq(2,12,2),c(2,12),seq(0,15,3))
show("height")
mtext("離台からの時間（秒）",side=1,outer=TRUE,cex=.93,line=-.25)
invisible(dev.off())
